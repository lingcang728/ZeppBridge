//! 一夜的逐点读数：心率、HRV、血氧、呼吸率，落在这条睡眠记录的起止之间。
//!
//! 心率、HRV、血氧本来就逐点存在 `metric_samples` 里。呼吸率入库时只折成按天的平均 / 最低 / 最高，
//! 逐分钟的值留在原始报文里，这里在读的时候现解（和 `hourly_steps` 同一个做法），不改归一化、不需要重放。

use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};

/// 一夜最长看这么久：再长的「睡眠」是坏记录，不为它扫一大段样本。
const MAX_NIGHT_HOURS: i64 = 24;
/// 一条线至少要两个点。
const MIN_POINTS: usize = 2;
/// 呼吸率报文的长度：UTC 一天，每分钟一个字节。
const MINUTES: usize = 1440;

/// 一份呼吸率报文 → (毫秒时刻, 次/分)。
///
/// `value.measurements` 是 base64 的 1440 字节，第 i 个字节是 `timestamp` 之后第 i 分钟的读数，0 是没测。
/// 起点是条目自己的 `timestamp`（UTC 零点），不是本地日零点：拿真实的夜晚核对过，非零的分钟只有按 UTC
/// 算才和睡眠的起止对得上。
fn respiratory_minutes(payload: &serde_json::Value) -> Vec<(i64, f64)> {
    let items = payload
        .as_array()
        .or_else(|| payload.get("items")?.as_array())
        .or_else(|| payload.get("data")?.as_array())
        .or_else(|| payload.get("data")?.get("items")?.as_array());
    let mut out = Vec::new();
    for item in items.into_iter().flatten() {
        let Some(start) = item.get("timestamp").and_then(|value| value.as_i64()) else {
            continue;
        };
        let Some(bytes) = item
            .pointer("/value/measurements")
            .and_then(|value| value.as_str())
            .and_then(|text| STANDARD.decode(text.trim()).ok())
            .filter(|bytes| bytes.len() == MINUTES)
        else {
            continue;
        };
        for (minute, byte) in bytes.iter().enumerate() {
            let value = f64::from(*byte);
            // 和归一化同一条线：生理上不可能的读数是传感器噪声。
            if (4.0..=60.0).contains(&value) {
                out.push((start + minute as i64 * 60_000, value));
            }
        }
    }
    out
}

impl Database {
    /// 这条睡眠记录起止之间有哪几条逐点序列；没有的不出现，一条都没有就是空列表。
    pub fn night_tracks(&self, sleep_id: &str) -> Result<Vec<NightTrack>> {
        let span: Option<(String, String, Option<String>)> = self
            .conn
            .query_row(
                "SELECT start_time, end_time, device_id FROM sleep_sessions_shown WHERE sleep_id = ?1",
                [sleep_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let Some((start, end, device)) = span else {
            return Ok(Vec::new());
        };
        let start = parse_datetime(&start, "sleep.start_time")?;
        let end = parse_datetime(&end, "sleep.end_time")?;
        if end <= start || end - start > Duration::hours(MAX_NIGHT_HOURS) {
            return Ok(Vec::new());
        }

        let mut tracks = Vec::new();
        let mut push = |metric: &str, unit: &str, points: Vec<(i64, f64)>| {
            if points.len() >= MIN_POINTS {
                tracks.push(NightTrack {
                    metric: metric.into(),
                    unit: unit.into(),
                    points,
                });
            }
        };
        let samples =
            |metric: &str| self.night_samples(metric, start, end, device.as_deref().unwrap_or(""));
        push("heart_rate", "bpm", samples("heart_rate")?);
        // 逐分钟的 RMSSD 优先；没有的表退回一夜只有几个点的 HRV。
        let rmssd = samples("hrv_rmssd")?;
        if rmssd.len() >= MIN_POINTS {
            push("hrv_rmssd", "ms", rmssd);
        } else {
            push("hrv", "ms", samples("hrv")?);
        }
        push("spo2", "%", samples("spo2")?);
        push(
            "respiratory_rate",
            "brpm",
            self.night_respiratory(start, end)?,
        );
        Ok(tracks)
    }

    /// 同一时刻几份读数只留一份：先要融合的，再要和这条睡眠同一块表的（和心率曲线同一个先后）。
    fn night_samples(
        &self,
        metric: &str,
        start: DateTime<Utc>,
        end: DateTime<Utc>,
        device: &str,
    ) -> Result<Vec<(i64, f64)>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT timestamp, value FROM metric_samples
             WHERE metric = ?1 AND timestamp >= ?2 AND timestamp <= ?3
             ORDER BY timestamp,
                 CASE source_scope WHEN 'user_fused' THEN 0 WHEN 'device' THEN 1 ELSE 2 END,
                 CASE WHEN device_id = ?4 THEN 0 ELSE 1 END, id",
        )?;
        let rows = stmt.query_map(
            params![metric, start.to_rfc3339(), end.to_rfc3339(), device],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?)),
        )?;
        let mut points: Vec<(i64, f64)> = Vec::new();
        for row in rows {
            let (timestamp, value) = row?;
            let at = parse_datetime(&timestamp, "metric_samples.timestamp")?.timestamp_millis();
            let repeated = points.last().is_some_and(|(last, _)| *last == at);
            if value.is_finite() && !repeated {
                points.push((at, value));
            }
        }
        Ok(points)
    }

    fn night_respiratory(
        &self,
        start: DateTime<Utc>,
        end: DateTime<Utc>,
    ) -> Result<Vec<(i64, f64)>> {
        // 按天的那几行记着自己是从哪份报文来的；前后各放宽一天，真正的范围由下面的时刻筛。
        let from = (start - Duration::days(1)).format("%Y-%m-%d").to_string();
        let to = (end + Duration::days(1)).format("%Y-%m-%d").to_string();
        let ids = self
            .conn
            .prepare_cached(
                "SELECT DISTINCT raw_record_id FROM daily_metrics
                 WHERE metric = 'respiratory_rate' AND date BETWEEN ?1 AND ?2
                   AND raw_record_id IS NOT NULL
                 ORDER BY raw_record_id",
            )?
            .query_map([from, to], |row| row.get::<_, i64>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let (first, last) = (start.timestamp_millis(), end.timestamp_millis());
        // 报文的天有重叠时，后拉到的盖住先拉到的。
        let mut points = BTreeMap::new();
        for id in ids {
            let Some((stored, zip)) = self.raw_payload(id)? else {
                continue;
            };
            // 一份坏报文只丢它自己那一段，不让整张图打不开。
            let Some(payload) = decode_raw_payload(stored, zip)
                .ok()
                .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            else {
                continue;
            };
            points.extend(
                respiratory_minutes(&payload)
                    .into_iter()
                    .filter(|(at, _)| (first..=last).contains(at)),
            );
        }
        Ok(points.into_iter().collect())
    }
}

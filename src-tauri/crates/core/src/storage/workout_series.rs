//! 运动逐点序列、圈与分段、详情抓取队列（从 storage/mod.rs 按领域拆出，逻辑不变）。

use super::*;

/// 有步频的采样点：(时刻, 步/分)。和 `workout_series_summary` 用同一个合理范围。
/// 暂停期间的不算：停下来那几十秒手表还在记零碎的步子，平均进去会把这一公里的步频拉低。
pub(super) fn cadence_points(
    samples: &[WorkoutSeriesSample],
    pauses: &[(DateTime<Utc>, DateTime<Utc>)],
) -> Vec<(DateTime<Utc>, f64)> {
    samples
        .iter()
        .filter_map(|sample| {
            let cadence = sample
                .cadence
                .filter(|value| value.is_finite() && *value > 0.0 && *value < 300.0)?;
            let at = DateTime::parse_from_rfc3339(&sample.timestamp)
                .ok()?
                .with_timezone(&Utc);
            if pauses.iter().any(|(start, end)| at >= *start && at < *end) {
                return None;
            }
            Some((at, cadence))
        })
        .collect()
}

/// 有心率的采样点：(时刻, 次/分)，暂停期间的不算。
///
/// 公里分段存的平均心率是解码时按整段墙钟求的、还截了尾：中途停过的那一公里会被停着时
/// 落下来的心率拉低（真实一例低了 4），其余每公里也常低 1。Zepp「公里详情」的心率是
/// 运动中的读数四舍五入。
pub(super) fn heart_rate_points(
    samples: &[WorkoutSeriesSample],
    pauses: &[(DateTime<Utc>, DateTime<Utc>)],
) -> Vec<(DateTime<Utc>, f64)> {
    samples
        .iter()
        .filter_map(|sample| {
            let heart_rate = sample
                .heart_rate
                .filter(|value| (25..=250).contains(value))?;
            let at = DateTime::parse_from_rfc3339(&sample.timestamp)
                .ok()?
                .with_timezone(&Utc);
            if pauses.iter().any(|(start, end)| at >= *start && at < *end) {
                return None;
            }
            Some((at, f64::from(heart_rate)))
        })
        .collect()
}

/// 整场平均配速（秒/公里）= 运动用时 ÷ 距离。
fn overall_pace_s_per_km(distance_m: Option<f64>, moving_seconds: Option<i64>) -> Option<f64> {
    let (distance, moving) = (distance_m?, moving_seconds?);
    (distance > 0.0 && moving > 0).then(|| moving as f64 * 1000.0 / distance)
}

/// 暂停区间，解析不了的跳过。
pub(super) fn pause_spans(pauses: &[WorkoutPause]) -> Vec<(DateTime<Utc>, DateTime<Utc>)> {
    pauses
        .iter()
        .filter_map(|pause| {
            let start = DateTime::parse_from_rfc3339(&pause.start_time).ok()?;
            let end = DateTime::parse_from_rfc3339(&pause.end_time).ok()?;
            (end > start).then(|| (start.with_timezone(&Utc), end.with_timezone(&Utc)))
        })
        .collect()
}

/// 给一个公里分段补上运动用时、按运动用时算的配速和步幅。
///
/// 存下来的 `duration_seconds` 是墙钟：中途按了暂停，那一公里就把停着的时间也算了进去，
/// 配速跟着慢了一截（真实一例：第 1 公里停了 74 秒，存的是 6'35"，Zepp 是 5'20"）。
/// 落在这一段里的暂停扣掉之后，和 Zepp「公里详情」的本段用时差不过 1 秒。
pub(super) fn apply_moving_time(
    split: &mut WorkoutSplitRow,
    pauses: &[(DateTime<Utc>, DateTime<Utc>)],
) {
    let (Ok(start), Ok(end)) = (
        DateTime::parse_from_rfc3339(&split.start_time),
        DateTime::parse_from_rfc3339(&split.end_time),
    ) else {
        return;
    };
    let (start, end) = (start.with_timezone(&Utc), end.with_timezone(&Utc));
    let paused: i64 = pauses
        .iter()
        .map(|(from, to)| (*to.min(&end) - *from.max(&start)).num_seconds().max(0))
        .sum();
    set_moving_seconds(split, split.duration_seconds - paused);
}

/// 最后不足一公里的那段：手表停表之后到运动结束之间常有几秒既不算暂停、也不算运动，
/// 扣暂停扣不掉。整场运动用时减去前面各公里的运动用时才是它（真实一例：78 → 70 秒，
/// Zepp 是 70.10）。只往小里改，整场用时缺失或对不上就不动。
pub(super) fn settle_last_partial(
    splits: &mut [WorkoutSplitRow],
    workout_moving_seconds: Option<i64>,
) {
    let (Some(total), Some((last, earlier))) = (workout_moving_seconds, splits.split_last_mut())
    else {
        return;
    };
    if !last.partial {
        return;
    }
    let before: i64 = earlier
        .iter()
        .map(|split| split.moving_seconds.unwrap_or(split.duration_seconds))
        .sum();
    let remaining = total - before;
    let current = last.moving_seconds.unwrap_or(last.duration_seconds);
    if remaining > 0 && remaining < current {
        set_moving_seconds(last, remaining);
    }
}

fn set_moving_seconds(split: &mut WorkoutSplitRow, moving: i64) {
    if moving <= 0 {
        return;
    }
    split.moving_seconds = Some(moving);
    if split.distance_m > 0.0 {
        split.pace_min_per_km = Some((moving as f64 / 60.0) / (split.distance_m / 1000.0));
        if let Some(cadence) = split.avg_cadence_spm.filter(|value| *value > 0.0) {
            let stride = split.distance_m * 100.0 / (moving as f64 / 60.0 * cadence);
            split.avg_stride_cm = Some((stride * 10.0).round() / 10.0);
        }
    }
}

/// `[start, end)` 里步频的平均，保留一位小数；区间里一个读数都没有就是 `None`。
pub(super) fn mean_cadence(points: &[(DateTime<Utc>, f64)], start: &str, end: &str) -> Option<f64> {
    let mean = mean_between(points, start, end)?;
    Some((mean * 10.0).round() / 10.0)
}

/// `[start, end)` 里读数的平均，不取整；区间里一个读数都没有就是 `None`。
pub(super) fn mean_between(points: &[(DateTime<Utc>, f64)], start: &str, end: &str) -> Option<f64> {
    let start = DateTime::parse_from_rfc3339(start)
        .ok()?
        .with_timezone(&Utc);
    let end = DateTime::parse_from_rfc3339(end).ok()?.with_timezone(&Utc);
    average_finite(
        points
            .iter()
            .filter(|(at, _)| *at >= start && *at < end)
            .map(|(_, value)| *value),
    )
}

pub(super) fn workout_series_summary(samples: &[WorkoutSeriesSample]) -> WorkoutSeriesSummary {
    let average_pace = average_finite(
        samples
            .iter()
            .filter_map(|sample| sample.pace)
            .filter(|value| *value > 0.0 && *value < 60.0),
    );
    let cadences: Vec<f64> = samples
        .iter()
        .filter_map(|sample| sample.cadence)
        .filter(|value| value.is_finite() && *value > 0.0 && *value < 300.0)
        .collect();
    let average_cadence = average_finite(cadences.iter().copied());
    let max_cadence = cadences.iter().copied().reduce(f64::max);
    let average_stride_cm = average_finite(
        samples
            .iter()
            .filter_map(|sample| sample.stride_cm)
            .filter(|value| *value > 0.0 && *value < 300.0),
    );

    // Ignore single-sample altitude jumps over 50 m. They are normally GPS or
    // pressure-sensor discontinuities and must not inflate cumulative climb.
    let altitudes: Vec<f64> = samples
        .iter()
        .filter_map(|sample| sample.altitude_m)
        .filter(|value| value.is_finite() && (-500.0..=10_000.0).contains(value))
        .collect();
    let (elevation_gain_m, elevation_loss_m) = if altitudes.len() < 2 {
        (None, None)
    } else {
        let mut gain = 0.0;
        let mut loss = 0.0;
        for pair in altitudes.windows(2) {
            let delta = pair[1] - pair[0];
            if delta.abs() > 50.0 {
                continue;
            }
            if delta > 0.0 {
                gain += delta;
            } else {
                loss += -delta;
            }
        }
        (Some(gain), Some(loss))
    };

    let powers: Vec<f64> = samples
        .iter()
        .filter_map(|sample| sample.power_watts)
        .filter(|value| value.is_finite() && *value >= 0.0 && *value < 2_000.0)
        .collect();

    WorkoutSeriesSummary {
        average_pace,
        average_cadence,
        max_cadence,
        average_stride_cm,
        elevation_gain_m,
        elevation_loss_m,
        average_power_watts: average_finite(powers.iter().copied()),
        max_power_watts: powers.iter().copied().reduce(f64::max),
        average_ground_contact_ms: average_finite(
            samples
                .iter()
                .filter_map(|sample| sample.ground_contact_ms)
                .filter(|value| *value > 0.0 && *value < 2_000.0),
        ),
        average_vertical_oscillation_mm: average_finite(
            samples
                .iter()
                .filter_map(|sample| sample.vertical_oscillation_mm)
                .filter(|value| *value > 0.0 && *value < 1_000.0),
        ),
        average_vertical_ratio_pct: average_finite(
            samples
                .iter()
                .filter_map(|sample| sample.vertical_ratio_pct)
                .filter(|value| *value > 0.0 && *value < 100.0),
        ),
        // The best equivalent pace is the smallest number of seconds, so this
        // is a minimum even though it reads as "best".
        best_equivalent_pace_s_per_km: samples
            .iter()
            .filter_map(|sample| plausible_equivalent_pace(sample.equivalent_pace_s_per_km))
            .reduce(f64::min),
    }
}

impl Database {
    /// 一次运动的心率区间分布，按区间顺序。
    pub fn workout_hr_zones(&self, workout_id: &str) -> Result<Vec<HeartRateZoneBucket>> {
        let mut stmt = self.conn.prepare(
            "SELECT zone_index, upper_bound_bpm, seconds FROM workout_hr_zones
              WHERE workout_id = ?1
                AND EXISTS (SELECT 1 FROM workouts_visible w WHERE w.workout_id = ?1)
              ORDER BY zone_index",
        )?;
        let rows = stmt.query_map([workout_id], |row| {
            Ok(HeartRateZoneBucket {
                index: row.get(0)?,
                upper_bound_bpm: row.get(1)?,
                seconds: row.get(2)?,
            })
        })?;
        let zones = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(self.trimmed_hr_zones(workout_id, &zones)?.unwrap_or(zones))
    }

    /// 一批运动的心率区间，按 workout_id 分桶、保持区间顺序。列表一页最多几百条：
    /// 分几次 `IN (...)` 读完，不逐条查（SQLite 的参数上限按最老的 999 算）。
    pub(super) fn hr_zones_for(
        &self,
        workout_ids: &[String],
    ) -> Result<HashMap<String, Vec<HeartRateZoneBucket>>> {
        let mut zones: HashMap<String, Vec<HeartRateZoneBucket>> = HashMap::new();
        for chunk in workout_ids.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let mut stmt = self.conn.prepare(&format!(
                "SELECT workout_id, zone_index, upper_bound_bpm, seconds
                 FROM workout_hr_zones WHERE workout_id IN ({placeholders})
                 ORDER BY workout_id, zone_index"
            ))?;
            let rows = stmt.query_map(rusqlite::params_from_iter(chunk.iter()), |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    HeartRateZoneBucket {
                        index: row.get(1)?,
                        upper_bound_bpm: row.get(2)?,
                        seconds: row.get(3)?,
                    },
                ))
            })?;
            for row in rows {
                let (workout_id, bucket) = row?;
                zones.entry(workout_id).or_default().push(bucket);
            }
        }
        self.apply_trimmed_hr_zones(&mut zones)?;
        Ok(zones)
    }

    pub(super) fn workout_exists(&self, workout_id: &str) -> Result<bool> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM workouts WHERE workout_id = ?1",
            [workout_id],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }

    /// 这条运动的总距离。
    ///
    /// 明细解码走 `kilo_pace` 兜底时要它：那份数据只给整公里，最后那截零头的
    /// 长度只能从汇总来。汇总里没有距离（室内、无 GPS）就返回 None，那时不补
    /// 零头，而不是猜一个。
    pub(super) fn workout_distance_meters(&self, workout_id: &str) -> Result<Option<f64>> {
        Ok(self
            .conn
            .query_row(
                "SELECT distance_meters FROM workouts WHERE workout_id = ?1",
                [workout_id],
                |row| row.get::<_, Option<f64>>(0),
            )
            .optional()?
            .flatten())
    }

    pub(super) fn workout_end_time(&self, workout_id: &str) -> Result<Option<DateTime<Utc>>> {
        let value: Option<String> = self
            .conn
            .query_row(
                "SELECT end_time FROM workouts WHERE workout_id = ?1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?;
        value
            .map(|text| parse_datetime(&text, "workouts.end_time"))
            .transpose()
    }

    pub fn pending_running_details(&self) -> Result<Vec<PendingWorkoutDetail>> {
        self.pending_running_details_limited(PENDING_WORKOUT_DETAIL_LIMIT)
    }

    pub fn pending_running_details_limited(
        &self,
        limit: usize,
    ) -> Result<Vec<PendingWorkoutDetail>> {
        let decay_before = (Utc::now() - WORKOUT_DETAIL_ATTEMPT_DECAY).to_rfc3339();
        let mut stmt = self.conn.prepare(
            "SELECT w.workout_id, w.zepp_source
             FROM workouts_visible w
             LEFT JOIN workout_detail_fetch_attempts a
               ON a.workout_id = w.workout_id AND a.source = w.zepp_source
             WHERE w.zepp_source IS NOT NULL
               AND TRIM(w.zepp_source) != ''
               AND NOT EXISTS (
                   -- 报文在、而且解开了才算拿到：被隔离的明细仍是待拉取（按失败次数退避）。
                   SELECT 1 FROM raw_records r
                   WHERE r.stream = 'workout_detail'
                     AND r.source_key = 'workout_detail:' || w.workout_id || ':' || w.zepp_source
                     AND NOT EXISTS (SELECT 1 FROM raw_quarantine q WHERE q.raw_record_id = r.id)
               )
               AND (
                   a.attempts IS NULL
                   OR a.attempts < ?1
                   OR a.updated_at < ?2
               )
             ORDER BY COALESCE(a.attempts, 0) ASC, w.start_time DESC
             LIMIT ?3",
        )?;
        let rows = stmt.query_map(
            rusqlite::params![MAX_WORKOUT_DETAIL_ATTEMPTS, decay_before, limit as i64],
            |row| {
                Ok(PendingWorkoutDetail {
                    workout_id: row.get(0)?,
                    source: row.get(1)?,
                })
            },
        )?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// 这条运动有没有一份读得懂的高级通道明细（`workout_detail:<id>:<source>`，报文在、而且没被隔离）。
    ///
    /// 同时连了官方授权和高级通道时，同一次运动两边各有一份明细；两份都会整份替换逐秒序列，
    /// 重放又按拉取先后走，于是后拉到的官方版把高级版冲掉——逐点距离、功率、触地时间一起没了（#143）。
    /// 高级版字段更全，以它为准：有它时官方明细不再写序列，只在没有它时兜底。
    /// 本机最新一份明细里 `memo` 的原文。写回备注时在它上面只改 `summary`。
    pub fn stored_detail_memo_raw(&self, workout_id: &str) -> Result<Option<String>> {
        let prefix = format!("workout_detail:{workout_id}:");
        let row: Option<(String, Option<Vec<u8>>)> = self
            .conn
            .query_row(
                "SELECT payload, payload_zip FROM raw_records
                 WHERE stream = 'workout_detail' AND substr(source_key, 1, length(?1)) = ?1
                 ORDER BY id DESC LIMIT 1",
                [prefix],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((payload, zip)) = row else {
            return Ok(None);
        };
        let text = super::payload::decode_raw_payload(payload, zip)?;
        let value: serde_json::Value = serde_json::from_str(&text)?;
        Ok(crate::decoder::workout_detail::memo_raw(&value))
    }

    pub fn has_legacy_workout_detail(&self, workout_id: &str) -> Result<bool> {
        let prefix = format!("workout_detail:{workout_id}:");
        let found: bool = self.conn.query_row(
            "SELECT EXISTS (
                 SELECT 1 FROM raw_records r
                 WHERE r.stream = 'workout_detail'
                   AND substr(r.source_key, 1, length(?1)) = ?1
                   AND NOT EXISTS (SELECT 1 FROM raw_quarantine q WHERE q.raw_record_id = r.id)
             )",
            [prefix],
            |row| row.get(0),
        )?;
        Ok(found)
    }

    /// 记下一次跑步明细拉取的结果。成功就清掉失败计数；失败则累加，过了
    /// [`WORKOUT_DETAIL_ATTEMPT_DECAY`] 的旧计数先衰减再记成第一次。
    pub fn record_workout_detail_fetch_result(
        &self,
        workout_id: &str,
        source: &str,
        ok: bool,
    ) -> Result<()> {
        if ok {
            self.conn.execute(
                "DELETE FROM workout_detail_fetch_attempts
                 WHERE workout_id = ?1 AND source = ?2",
                [workout_id, source],
            )?;
            return Ok(());
        }
        let now = Utc::now().to_rfc3339();
        let decay_before = (Utc::now() - WORKOUT_DETAIL_ATTEMPT_DECAY).to_rfc3339();
        self.conn.execute(
            "INSERT INTO workout_detail_fetch_attempts(workout_id, source, attempts, updated_at)
             VALUES(?1, ?2, 1, ?3)
             ON CONFLICT(workout_id, source) DO UPDATE SET
               attempts = CASE
                 WHEN workout_detail_fetch_attempts.updated_at < ?4 THEN 1
                 ELSE workout_detail_fetch_attempts.attempts + 1
               END,
               updated_at = excluded.updated_at",
            rusqlite::params![workout_id, source, now, decay_before],
        )?;
        Ok(())
    }

    pub fn replace_workout_series(&self, workout_id: &str, decoded: &DecodedWorkout) -> Result<()> {
        // 差分链断掉时解码侧会截断轨迹而不是平移它；这里留一条不含坐标的
        // warn，说明这条轨迹缺了尾巴，方便对照报告排查。
        if decoded.route_dropped_points > 0 {
            tracing::warn!(
                "workout {workout_id} 的轨迹被截断：{} 个后续点位置不可知，未入库",
                decoded.route_dropped_points
            );
        }
        self.conn.execute(
            "DELETE FROM workout_samples WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.conn.execute(
            "DELETE FROM route_points WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.conn.execute(
            "DELETE FROM workout_pauses WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.conn.execute(
            "DELETE FROM workout_splits WHERE workout_id = ?1",
            [workout_id],
        )?;
        // 圈也要先清掉。**这一条一度漏了**，而这个函数叫 `replace_`：
        // `workout_laps` 是和圈一起加进来的新表，它和上面几张一样没有唯一
        // 索引——那几张不出问题，靠的正是这里的 DELETE。漏掉它，每重放一次
        // 圈就翻一倍（本机实测 341 → 682，341 组 (workout_id, lap_index)
        // 一个不落全是两份），`.fit` 里每圈导两遍，界面上每圈列两行。
        // 第一次重放看起来完全正常，所以它只会在下一次推修订号时才爆出来。
        self.conn.execute(
            "DELETE FROM workout_laps WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.conn.execute(
            "DELETE FROM workout_strength_sets WHERE workout_id = ?1",
            [workout_id],
        )?;

        {
            let mut insert = self.conn.prepare(
                "INSERT INTO workout_samples
                    (workout_id, timestamp, heart_rate, pace, speed, cadence, altitude, stride,
                     power_watts, ground_contact_ms, vertical_oscillation_mm, vertical_ratio_pct,
                     equivalent_pace_s, distance_m)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            )?;
            for sample in &decoded.samples {
                insert.execute(params![
                    workout_id,
                    sample.timestamp.to_rfc3339(),
                    sample.heart_rate,
                    sample.pace,
                    sample.speed,
                    sample.cadence,
                    sample.altitude_m,
                    sample.stride_cm,
                    sample.power_watts,
                    sample.ground_contact_ms,
                    sample.vertical_oscillation_mm,
                    sample.vertical_ratio_pct,
                    sample.equivalent_pace_s_per_km,
                    sample.distance_m,
                ])?;
            }
        }
        {
            let mut insert = self.conn.prepare(
                "INSERT INTO route_points
                    (workout_id, timestamp, latitude, longitude, altitude, segment_start)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )?;
            for point in &decoded.route {
                insert.execute(params![
                    workout_id,
                    point.timestamp.to_rfc3339(),
                    point.latitude,
                    point.longitude,
                    point.altitude_m,
                    point.segment_start,
                ])?;
            }
        }
        {
            let mut insert = self.conn.prepare(
                "INSERT INTO workout_pauses
                    (workout_id, start_time, end_time, kind)
                 VALUES (?1, ?2, ?3, ?4)",
            )?;
            for pause in &decoded.pauses {
                insert.execute(params![
                    workout_id,
                    pause.start_time.to_rfc3339(),
                    pause.end_time.to_rfc3339(),
                    pause.kind,
                ])?;
            }
        }
        {
            let mut insert = self.conn.prepare(
                "INSERT INTO workout_splits
                    (workout_id, split_index, start_time, end_time, distance_m,
                     duration_seconds, pace_min_per_km, avg_hr, max_hr,
                     elevation_gain_m, elevation_loss_m, partial)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            )?;
            for split in &decoded.splits {
                insert.execute(params![
                    workout_id,
                    split.index,
                    split.start_time.to_rfc3339(),
                    split.end_time.to_rfc3339(),
                    split.distance_m,
                    split.duration_seconds,
                    split.pace_min_per_km,
                    split.avg_hr,
                    split.max_hr,
                    split.elevation_gain_m,
                    split.elevation_loss_m,
                    i64::from(split.partial),
                ])?;
            }
        }
        {
            let mut insert = self.conn.prepare(
                "INSERT INTO workout_laps
                    (workout_id, lap_index, start_time, end_time, distance_m,
                     duration_seconds, avg_hr, max_hr, pool_json, stats_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )?;
            for lap in &decoded.laps {
                insert.execute(params![
                    workout_id,
                    lap.index,
                    lap.start_time.to_rfc3339(),
                    lap.end_time.to_rfc3339(),
                    lap.distance_m,
                    lap.duration_seconds,
                    lap.avg_hr,
                    lap.max_hr,
                    lap.pool.as_ref().map(serde_json::to_string).transpose()?,
                    lap.stats.as_ref().map(serde_json::to_string).transpose()?,
                ])?;
            }
        }
        self.insert_strength_sets(workout_id, &decoded.strength_sets)?;
        // 补进来的训记组盖在云端的组上面（`strength_overlay`）。
        self.reapply_strength_overlay(workout_id)?;

        self.conn.execute(
            "UPDATE workouts
             SET gps_available = CASE WHEN ?2 > 0 THEN 1 ELSE gps_available END,
                 sample_count = ?3
             WHERE workout_id = ?1",
            params![
                workout_id,
                decoded.route.len() as i64,
                decoded.samples.len() as i64,
            ],
        )?;
        self.refresh_workout_trim(workout_id)?;
        Ok(())
    }

    /// 把这些组写进 `workout_strength_sets`（调用方先删旧的）。
    pub(super) fn insert_strength_sets(
        &self,
        workout_id: &str,
        sets: &[crate::models::StrengthSetRow],
    ) -> Result<()> {
        {
            let mut insert = self.conn.prepare(
                "INSERT INTO workout_strength_sets
                    (workout_id, set_index, action_code, exercise_key, muscle_group,
                     reps, weight_value, weight_unit, weight_kg, duration_ms, avg_hr, calories_kcal,
                     exercise_label, bodyweight)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            )?;
            for set in sets {
                insert.execute(params![
                    workout_id,
                    set.set_index,
                    set.action_code,
                    set.exercise_key,
                    set.muscle_group,
                    set.reps,
                    set.weight_value,
                    set.weight_unit,
                    set.weight_kg,
                    set.duration_ms,
                    set.avg_hr,
                    set.calories_kcal,
                    // 只有导入（训记）的组带名字；Zepp 的组名字按编号查目录，读时补、不落库。
                    set.exercise_name
                        .as_deref()
                        .filter(|_| set.action_code < -1),
                    set.bodyweight,
                ])?;
            }
        }
        Ok(())
    }

    pub fn get_workout_series(&self, workout_id: &str) -> Result<WorkoutSeries> {
        // All public readers (desktop, MCP, REST and exports) share this gate.
        // Internal detail persistence deliberately continues to use the base table.
        let hidden: bool = self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM workout_local_state WHERE workout_id = ?1 AND hidden = 1)",
            [workout_id],
            |row| row.get(0),
        )?;
        if hidden {
            return Err(ZeppBridgeError::DataUnavailable("运动记录不存在".into()));
        }
        let mut samples = {
            let mut stmt = self.conn.prepare(
                "SELECT timestamp, heart_rate, pace, speed, cadence, altitude, stride,
                        power_watts, ground_contact_ms, vertical_oscillation_mm,
                        vertical_ratio_pct, equivalent_pace_s, distance_m
                 FROM workout_samples_shown WHERE workout_id = ?1 ORDER BY timestamp",
            )?;
            let rows = stmt.query_map([workout_id], |row| {
                Ok(WorkoutSeriesSample {
                    timestamp: row.get(0)?,
                    heart_rate: row.get(1)?,
                    pace: row.get(2)?,
                    speed: row.get(3)?,
                    cadence: row.get(4)?,
                    altitude_m: row.get(5)?,
                    stride_cm: row.get(6)?,
                    power_watts: row.get(7)?,
                    ground_contact_ms: row.get(8)?,
                    vertical_oscillation_mm: row.get(9)?,
                    vertical_ratio_pct: row.get(10)?,
                    equivalent_pace_s_per_km: row.get(11)?,
                    distance_m: row.get(12)?,
                })
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        for sample in &mut samples {
            sample.pace = pace_minutes_per_kilometre(sample.pace, sample.speed);
            sample.equivalent_pace_s_per_km =
                plausible_equivalent_pace(sample.equivalent_pace_s_per_km);
        }

        let route = {
            let mut stmt = self.conn.prepare(
                "SELECT timestamp, latitude, longitude, altitude, segment_start
                 FROM route_points_shown WHERE workout_id = ?1 ORDER BY timestamp",
            )?;
            let rows = stmt.query_map([workout_id], |row| {
                Ok(WorkoutRoutePoint {
                    segment_start: row.get(4)?,
                    timestamp: row.get(0)?,
                    latitude: row.get(1)?,
                    longitude: row.get(2)?,
                    altitude_m: row.get(3)?,
                })
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };

        let pauses = {
            let mut stmt = self.conn.prepare(
                "SELECT start_time, end_time, kind
                 FROM workout_pauses_shown WHERE workout_id = ?1 ORDER BY start_time",
            )?;
            let rows = stmt.query_map([workout_id], |row| {
                Ok(WorkoutPause {
                    start_time: row.get(0)?,
                    end_time: row.get(1)?,
                    kind: row.get(2)?,
                })
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };

        let summary = workout_series_summary(&samples);
        let (recorded_distance_m, recorded_moving_seconds): (Option<f64>, Option<i64>) = self
            .conn
            .query_row(
                "SELECT distance_meters, moving_seconds FROM workouts_visible WHERE workout_id = ?1 LIMIT 1",
                [workout_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .unwrap_or((None, None));
        // 跑步机上的海拔只是气压计的漂移：人没有升降，跑带的坡度也不在逐点数据里。照着算只会得出一个 0。
        let climbs = if self.is_treadmill(workout_id)? {
            None
        } else {
            crate::workout_climbs::detect_climbs(&samples, recorded_distance_m)
        };

        let mut splits = self.load_workout_splits(workout_id)?;
        let mut laps = self.load_workout_laps(workout_id)?;
        // 分段和记圈本身不存步频；按它们的起止时间从逐点采样里求平均。
        let spans = pause_spans(&pauses);
        let cadence_at = cadence_points(&samples, &spans);
        let heart_rate_at = heart_rate_points(&samples, &spans);
        for split in &mut splits {
            split.avg_cadence_spm = mean_cadence(&cadence_at, &split.start_time, &split.end_time);
            if let Some(mean) = mean_between(&heart_rate_at, &split.start_time, &split.end_time) {
                split.avg_hr = Some(mean.round() as i32);
            }
            apply_moving_time(split, &spans);
        }
        settle_last_partial(&mut splits, recorded_moving_seconds);
        for lap in &mut laps {
            lap.avg_cadence_spm = mean_cadence(&cadence_at, &lap.start_time, &lap.end_time);
        }
        let strength = self.load_workout_strength(workout_id)?;
        let intervals = crate::workout_intervals::summarize(
            &laps,
            &samples,
            overall_pace_s_per_km(recorded_distance_m, recorded_moving_seconds),
        );

        Ok(WorkoutSeries {
            workout_id: workout_id.to_owned(),
            samples,
            route,
            pauses,
            splits,
            laps,
            summary,
            climbs,
            strength,
            intervals,
            detail_status: self.workout_detail_status(workout_id)?,
        })
    }

    fn is_treadmill(&self, workout_id: &str) -> Result<bool> {
        Ok(self
            .conn
            .query_row(
                "SELECT COALESCE(workout_type_override, workout_type) = 'treadmill'
                   FROM workouts_visible WHERE workout_id = ?1 LIMIT 1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or(false))
    }

    /// 和这条运动同一课程（课程名一样）的各次，按时间先后；每次只取快段与恢复的汇总。
    /// 不是课程、或认不出快段的那几次不列。至多最近 `limit` 次。
    ///
    /// 课程名比较前把连续空白并成一个、去掉首尾空白：同一份课表在 Zepp 里有时写成
    /// 「周五  金字塔…」，有时是「周五 金字塔…」。
    pub fn course_history(
        &self,
        workout_id: &str,
        limit: usize,
    ) -> Result<Vec<crate::workout_intervals::CourseSession>> {
        let title: Option<String> = self
            .conn
            .query_row(
                "SELECT json_extract(cloud_summary_json, '$.course_title') FROM workouts_visible WHERE workout_id = ?1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        let normalize = |title: &str| title.split_whitespace().collect::<Vec<_>>().join(" ");
        let Some(title) = title
            .map(|title| normalize(&title))
            .filter(|title| !title.is_empty())
        else {
            return Ok(Vec::new());
        };
        let sessions: Vec<(String, String, Option<f64>, Option<i64>)> = {
            let mut statement = self.conn.prepare(
                "SELECT workout_id, start_time, distance_meters, moving_seconds,
                        json_extract(cloud_summary_json, '$.course_title')
                 FROM workouts_visible
                 WHERE json_extract(cloud_summary_json, '$.course_title') IS NOT NULL
                 ORDER BY start_time DESC",
            )?;
            let rows = statement.query_map([], |row| {
                Ok((
                    (row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?),
                    row.get::<_, String>(4)?,
                ))
            })?;
            let mut same = Vec::new();
            for row in rows {
                let (session, course) = row?;
                if normalize(&course) == title {
                    same.push(session);
                }
                if same.len() >= limit {
                    break;
                }
            }
            same
        };
        let mut history = Vec::new();
        for (id, start_time, distance, moving) in sessions.into_iter().rev() {
            let laps = self.load_workout_laps(&id)?;
            if !laps
                .iter()
                .any(|lap| lap.stats.as_ref().is_some_and(|stats| stats.kind.is_some()))
            {
                continue;
            }
            let samples = self.load_heart_rate_samples(&id)?;
            let Some(summary) = crate::workout_intervals::summarize(
                &laps,
                &samples,
                overall_pace_s_per_km(distance, moving),
            ) else {
                continue;
            };
            history.push(crate::workout_intervals::CourseSession {
                workout_id: id,
                start_time,
                fast_reps: summary.reps.len(),
                fast_pace_s_per_km: summary.fast_pace_s_per_km,
                fast_hr_bpm: summary.fast_hr_bpm,
                recovery_drop_bpm: summary.recovery_drop_bpm,
            });
        }
        Ok(history)
    }

    /// 只读心率的逐点采样：同课程对比要翻好几次运动，不必把整份序列都读出来。
    fn load_heart_rate_samples(&self, workout_id: &str) -> Result<Vec<WorkoutSeriesSample>> {
        let mut statement = self.conn.prepare(
            "SELECT timestamp, heart_rate FROM workout_samples_shown
             WHERE workout_id = ?1 AND heart_rate IS NOT NULL ORDER BY timestamp",
        )?;
        let rows = statement.query_map([workout_id], |row| {
            Ok(WorkoutSeriesSample {
                timestamp: row.get(0)?,
                heart_rate: row.get(1)?,
                ..Default::default()
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// 库里这条运动的每一组，原样（不按云端汇总对齐、不补目录名）。
    pub(super) fn stored_strength_sets(
        &self,
        workout_id: &str,
    ) -> Result<Vec<crate::models::StrengthSetRow>> {
        {
            let mut stmt = self.conn.prepare(
                "SELECT set_index, action_code, exercise_key, muscle_group,
                        reps, weight_value, weight_unit, weight_kg,
                        duration_ms, avg_hr, calories_kcal, exercise_label, bodyweight
                 FROM workout_strength_sets
                 WHERE workout_id = ?1
                 ORDER BY set_index",
            )?;
            let rows = stmt.query_map([workout_id], |row| {
                Ok(StrengthSetRow {
                    set_index: row.get(0)?,
                    action_code: row.get(1)?,
                    exercise_key: row.get(2)?,
                    muscle_group: row.get(3)?,
                    reps: row.get(4)?,
                    weight_value: row.get(5)?,
                    weight_unit: row.get(6)?,
                    weight_kg: row.get(7)?,
                    duration_ms: row.get(8)?,
                    avg_hr: row.get(9)?,
                    calories_kcal: row.get(10)?,
                    exercise_name: row.get(11)?,
                    secondary_muscle_groups: Vec::new(),
                    bodyweight: row.get(12)?,
                })
            })?;
            Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
        }
    }

    pub fn load_workout_strength(&self, workout_id: &str) -> Result<Option<StrengthWorkoutDetail>> {
        let sets = self.stored_strength_sets(workout_id)?;

        struct StrengthRowMeta {
            is_strength: bool,
            total_sets: Option<i32>,
            total_reps: Option<i32>,
            rest_seconds: Option<i64>,
            groups_json: Option<String>,
        }

        let meta = self
            .conn
            .query_row(
                "SELECT workout_type, workout_type_override, zepp_type,
                        strength_total_sets, strength_total_reps,
                        strength_rest_seconds, strength_groups_json
                 FROM workouts WHERE workout_id = ?1 LIMIT 1",
                [workout_id],
                |row| {
                    let wtype: String = row.get(0)?;
                    let override_type: Option<String> = row.get(1)?;
                    let zepp_type: Option<i32> = row.get(2)?;
                    let effective = override_type.as_deref().unwrap_or(wtype.as_str());
                    Ok(StrengthRowMeta {
                        is_strength: effective == "strength" || zepp_type == Some(52),
                        total_sets: row.get(3)?,
                        total_reps: row.get(4)?,
                        rest_seconds: row.get(5)?,
                        groups_json: row.get(6)?,
                    })
                },
            )
            .optional()?;

        let (is_strength_workout, total_sets, total_reps, rest_seconds, groups_json) = match meta {
            Some(m) => (
                m.is_strength,
                m.total_sets,
                m.total_reps,
                m.rest_seconds,
                m.groups_json,
            ),
            None => (false, None, None, None, None),
        };

        // 用户选了「逐组用文件里的」：不再按云端的逐组列表对齐，否则改过的次数又被换回去。
        // 手工录入和训记补的组同理，但 Zepp 自己报的总组数仍是事实，照给。
        let from_file = self.fit_sets_from_file(workout_id)?;
        let local = from_file || self.has_local_strength_sets(workout_id)?;
        let mut detail = crate::decoder::strength::build_strength_workout_detail(
            sets,
            is_strength_workout,
            total_sets.filter(|_| !from_file),
            total_reps.filter(|_| !from_file),
            rest_seconds,
            groups_json.as_deref().filter(|_| !local),
        );
        // 动作目录缓存在就补上 Zepp 的动作名与主 / 辅肌群（读时补、不落库：
        // 目录晚到或更新后，老运动不用重放就能看到）。
        if let Some(detail) = detail.as_mut() {
            if let Some(dir) = self.data_dir() {
                let cache = crate::decoder::strength_catalog::read_any_catalog_cache(&dir);
                crate::decoder::strength_catalog::enrich_strength_detail(detail, cache.as_ref());
            }
        }
        Ok(detail)
    }

    pub(super) fn fetched_at_for_raw(&self, raw_record_id: Option<i64>) -> Option<DateTime<Utc>> {
        let raw_record_id = raw_record_id?;
        let timestamp: Option<String> = self
            .conn
            .query_row(
                "SELECT fetched_at FROM raw_records WHERE id = ?1",
                [raw_record_id],
                |row| row.get(0),
            )
            .optional()
            .ok()
            .flatten();
        timestamp.and_then(|value| parse_datetime(&value, "raw_records.fetched_at").ok())
    }

    pub(super) fn replace_sleep_stages(
        &self,
        sleep_id: &str,
        stages: &[SleepStageSlice],
    ) -> Result<()> {
        self.conn
            .prepare_cached("DELETE FROM sleep_stages WHERE sleep_id = ?1")?
            .execute([sleep_id])?;
        let mut insert = self.conn.prepare_cached(
            "INSERT INTO sleep_stages (sleep_id, stage, start_time, end_time, raw_mode)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        for stage in stages {
            insert.execute(params![
                sleep_id,
                stage.stage,
                stage.start_time.to_rfc3339(),
                stage.end_time.to_rfc3339(),
                stage.raw_mode,
            ])?;
        }
        Ok(())
    }

    pub(super) fn replace_sleep_nap_stages(
        &self,
        sleep_id: &str,
        stages: &[SleepStageSlice],
    ) -> Result<()> {
        self.conn
            .prepare_cached("DELETE FROM sleep_nap_stages WHERE sleep_id = ?1")?
            .execute([sleep_id])?;
        let mut insert = self.conn.prepare_cached(
            "INSERT INTO sleep_nap_stages (sleep_id, stage, start_time, end_time, raw_mode)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        for stage in stages {
            insert.execute(params![
                sleep_id,
                stage.stage,
                stage.start_time.to_rfc3339(),
                stage.end_time.to_rfc3339(),
                stage.raw_mode,
            ])?;
        }
        Ok(())
    }

    pub(super) fn load_workout_laps(&self, workout_id: &str) -> Result<Vec<WorkoutLapRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT lap_index, start_time, end_time, distance_m, duration_seconds,
                    avg_hr, max_hr, pool_json, stats_json
             FROM workout_laps_shown WHERE workout_id = ?1 ORDER BY lap_index",
        )?;
        let rows = stmt.query_map([workout_id], |row| {
            Ok(WorkoutLapRow {
                index: row.get(0)?,
                start_time: row.get(1)?,
                end_time: row.get(2)?,
                distance_m: row.get(3)?,
                duration_seconds: row.get(4)?,
                avg_hr: row.get(5)?,
                max_hr: row.get(6)?,
                avg_cadence_spm: None,
                pool: row
                    .get::<_, Option<String>>(7)?
                    .and_then(|text| serde_json::from_str(&text).ok()),
                stats: row
                    .get::<_, Option<String>>(8)?
                    .and_then(|text| serde_json::from_str(&text).ok()),
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub(crate) fn load_workout_splits(&self, workout_id: &str) -> Result<Vec<WorkoutSplitRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT split_index, start_time, end_time, distance_m, duration_seconds,
                    pace_min_per_km, avg_hr, max_hr, elevation_gain_m, elevation_loss_m, partial
             FROM workout_splits_shown WHERE workout_id = ?1 ORDER BY split_index",
        )?;
        let rows = stmt.query_map([workout_id], |row| {
            Ok(WorkoutSplitRow {
                index: row.get(0)?,
                start_time: row.get(1)?,
                end_time: row.get(2)?,
                distance_m: row.get(3)?,
                duration_seconds: row.get(4)?,
                pace_min_per_km: row.get(5)?,
                avg_hr: row.get(6)?,
                max_hr: row.get(7)?,
                elevation_gain_m: row.get(8)?,
                elevation_loss_m: row.get(9)?,
                partial: row.get::<_, i64>(10)? != 0,
                avg_cadence_spm: None,
                moving_seconds: None,
                avg_stride_cm: None,
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }
}

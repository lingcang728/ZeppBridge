//! 同一晚睡眠的几个版本：云端改了之后，改之前的那版留在本机，用户可以换回去。
//!
//! 云端每天只有一个主睡眠槽位，白天坐着被误判成睡眠时，前一晚会被改掉。两段时间算不算
//! 同一次睡眠，全项目只有一条规则：重叠部分达到较短那段的一半。
//!
//! - 不到一半：两段不同的睡眠，都留着；
//! - 达到一半：同一次睡眠的修订，用新的。改动大（起点、终点或时长差一小时以上）、而且旧版是
//!   醒来一小时以后取到的，旧版进 `sleep_versions`。小修正和睡到一半的同步不留。
//!
//! 用户选了旧版（`chosen`）之后，同一次睡眠的新报文不再写进 `sleep_sessions`，只更新这里的
//! 最新版，换回去时用。同步和整库重放走的都是 `insert_sleep_session_checked`，一处拦住就够。

use super::*;
use crate::contract::{SLEEP_SETTLED_MINUTES, SLEEP_VERSION_CHANGE_MINUTES};
use crate::models::SleepStageSlice;
use crate::official::fetch::{PROVIDER, SOURCE_PREFIX};

type Span = (DateTime<Utc>, DateTime<Utc>);

/// 两段时间是不是同一次睡眠。SQL 里的同一条规则见 [`same_sleep_sql`]。
pub(super) fn same_sleep(left: Span, right: Span) -> bool {
    let overlap = left.1.min(right.1) - left.0.max(right.0);
    let shorter = (left.1 - left.0).min(right.1 - right.0);
    overlap > Duration::zero() && overlap * 2 >= shorter
}

/// [`same_sleep`] 的 SQL 写法，四个参数是两段睡眠起止时间的列名或占位符。
/// 儒略日是浮点数，刚好一半时差在末位，所以放宽不到一秒。
pub(super) fn same_sleep_sql(start: &str, end: &str, other_start: &str, other_end: &str) -> String {
    let day = |value: &str| format!("julianday({value})");
    let (start, end) = (day(start), day(end));
    let (other_start, other_end) = (day(other_start), day(other_end));
    format!(
        "({start} < {other_end} AND {end} > {other_start}
          AND 2 * (MIN({end}, {other_end}) - MAX({start}, {other_start})) + 0.00001
              >= MIN({end} - {start}, {other_end} - {other_start}))"
    )
}

fn changed_a_lot(old: &SleepSession, new: &SleepSession) -> bool {
    let limit = SLEEP_VERSION_CHANGE_MINUTES;
    (old.start_time - new.start_time).num_minutes().abs() >= limit
        || (old.end_time - new.end_time).num_minutes().abs() >= limit
        || i64::from((old.duration_minutes - new.duration_minutes).abs()) >= limit
}

/// 一段睡眠属于哪个通道。只有这两个通道的编号由起止时刻拼成、会互相顶替。
fn channel_of(sleep_id: &str) -> Option<&'static str> {
    ["band", "official"]
        .into_iter()
        .find(|channel| sleep_id.starts_with(&format!("{channel}:")))
}

/// 一版睡眠的完整内容。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct SleepVersionContent {
    session: SleepSession,
    rem_seconds: Option<i64>,
    nap_total_seconds: Option<i64>,
    nap_stages: Vec<SleepStageSlice>,
    resting_hr: Option<f64>,
}

impl SleepVersionContent {
    pub(super) fn span(&self) -> Span {
        (self.session.start_time, self.session.end_time)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SleepVersion {
    pub id: i64,
    pub start_time: String,
    pub end_time: String,
    pub duration_minutes: i32,
    pub score: Option<i32>,
    pub fetched_at: String,
    /// 云端现在给的就是这一版。
    pub latest: bool,
}

struct StoredVersion {
    id: i64,
    channel: String,
    device_id: String,
    span: Span,
    fetched_at: String,
    content: SleepVersionContent,
}

/// 旧通道报文里和一条日指标同一个槽位（同设备、同醒来日）的睡眠；同日几段取最长的。
/// 条目自己没写设备时，睡眠会从摘要里补上序列号，日指标不补，所以缺设备的只比日期。
fn slot_sleep<'a>(metric: &DailyMetric, sessions: &'a [SleepSession]) -> Option<&'a SleepSession> {
    sessions
        .iter()
        .filter(|session| {
            (metric.device_id.is_none() || session.device_id == metric.device_id)
                && wake_day(session) == metric.date
        })
        .max_by_key(|session| session.duration_minutes)
}

fn wake_day(session: &SleepSession) -> String {
    session
        .end_time
        .with_timezone(&Local)
        .date_naive()
        .to_string()
}

impl Database {
    /// 一份睡眠报文里的各段睡眠；解析不了就当没有，归一化那一步会照常报错。
    pub(super) fn incoming_sleep(&self, record: &RawRecord) -> Vec<SleepVersionContent> {
        if record.source_key.starts_with(SOURCE_PREFIX) {
            return Normalizer::normalize_official_sleep(&record.payload)
                .into_iter()
                .map(|night| SleepVersionContent {
                    session: night.session,
                    rem_seconds: night.rem_seconds,
                    nap_total_seconds: night.nap_total_seconds,
                    nap_stages: night.nap_stages,
                    resting_hr: None,
                })
                .collect();
        }
        let zone = self.device_time_zone().ok().flatten();
        let Ok(band) = Normalizer::normalize_band_data_in_zone(&record.payload, zone.as_deref())
        else {
            return Vec::new();
        };
        let resting = |session: &SleepSession| {
            band.daily_metrics
                .iter()
                .filter(|metric| metric.metric == "resting_hr")
                .find(|metric| {
                    slot_sleep(metric, &band.sleep_sessions)
                        .is_some_and(|slot| slot.sleep_id == session.sleep_id)
                })
                .map(|metric| metric.value)
        };
        band.sleep_sessions
            .iter()
            .map(|session| SleepVersionContent {
                session: session.clone(),
                rem_seconds: None,
                nap_total_seconds: None,
                nap_stages: Vec::new(),
                resting_hr: resting(session),
            })
            .collect()
    }

    /// 新报文写进库之前：即将被大幅改掉的旧版留一份；用户已经选定旧版的那晚，只更新最新版。
    pub(super) fn keep_sleep_versions(&self, incoming: &[SleepVersionContent]) -> Result<()> {
        for next in incoming {
            let session = &next.session;
            let Some(channel) = channel_of(&session.sleep_id) else {
                continue;
            };
            let span = next.span();
            if self.sleep_locked_to_version(session)? {
                // 云端自己改回了用户选的那一版：不用再锁，照常跟着云端走。
                let agreed = self.conn.execute(
                    "UPDATE sleep_versions SET chosen = 0
                      WHERE chosen = 1 AND channel = ?1 AND device_id = ?2
                        AND start_time = ?3 AND end_time = ?4",
                    params![
                        channel,
                        session.device_id.as_deref().unwrap_or_default(),
                        span.0.to_rfc3339(),
                        span.1.to_rfc3339(),
                    ],
                )?;
                if agreed == 0 {
                    self.store_sleep_version(channel, next, &Utc::now().to_rfc3339())?;
                }
                continue;
            }
            for sleep_id in self.same_sleep_rows(channel, session.device_id.as_deref(), span)? {
                let Some((old, fetched_at)) = self.stored_sleep_content(&sleep_id)? else {
                    continue;
                };
                let settled = parse_datetime(&fetched_at, "raw_records.fetched_at")?
                    - old.session.end_time
                    >= Duration::minutes(SLEEP_SETTLED_MINUTES);
                if settled && changed_a_lot(&old.session, session) {
                    self.store_sleep_version(channel, &old, &fetched_at)?;
                }
            }
        }
        Ok(())
    }

    /// 用户是不是给这次睡眠选定了某一版。
    pub(super) fn sleep_locked_to_version(&self, session: &SleepSession) -> Result<bool> {
        let Some(channel) = channel_of(&session.sleep_id) else {
            return Ok(false);
        };
        let sql = format!(
            "SELECT EXISTS(SELECT 1 FROM sleep_versions
              WHERE chosen = 1 AND channel = ?1 AND device_id = ?2 AND {})",
            same_sleep_sql("start_time", "end_time", "?3", "?4")
        );
        Ok(self.conn.prepare_cached(&sql)?.query_row(
            params![
                channel,
                session.device_id.as_deref().unwrap_or_default(),
                session.start_time.to_rfc3339(),
                session.end_time.to_rfc3339(),
            ],
            |row| row.get(0),
        )?)
    }

    /// 这次睡眠还有哪些别的版本，最近取到的在前。现在显示的这一版不在里面。
    pub fn sleep_versions(&self, sleep_id: &str) -> Result<Vec<SleepVersion>> {
        let Some((current, current_fetched)) = self.stored_sleep_content(sleep_id)? else {
            return Ok(Vec::new());
        };
        let session = &current.session;
        let Some(channel) = channel_of(sleep_id) else {
            return Ok(Vec::new());
        };
        let span = current.span();
        let versions = self.versions_of(channel, session.device_id.as_deref(), span)?;
        let locked = self.sleep_locked_to_version(session)?;
        let newest = versions
            .iter()
            .map(|version| version.fetched_at.clone())
            .max();
        Ok(versions
            .into_iter()
            .filter(|version| version.span != span)
            .map(|version| SleepVersion {
                id: version.id,
                start_time: version.span.0.to_rfc3339(),
                end_time: version.span.1.to_rfc3339(),
                duration_minutes: version.content.session.duration_minutes,
                score: version.content.session.score,
                latest: locked
                    && newest.as_deref() == Some(version.fetched_at.as_str())
                    && version.fetched_at > current_fetched,
                fetched_at: version.fetched_at,
            })
            .collect())
    }

    /// 换成某一版，返回换完以后这条睡眠的编号；没有这一版就是 `None`。调用方负责拿写锁。
    pub fn choose_sleep_version(&self, version_id: i64) -> Result<Option<String>> {
        let Some(wanted) = self.sleep_version(version_id)? else {
            return Ok(None);
        };
        let transaction = self.conn.unchecked_transaction()?;
        let device = Some(wanted.device_id.as_str());
        let mut days = BTreeSet::new();
        for sleep_id in self.same_sleep_rows(&wanted.channel, device, wanted.span)? {
            if let Some((current, fetched_at)) = self.stored_sleep_content(&sleep_id)? {
                days.insert(wake_day(&current.session));
                self.store_sleep_version(&wanted.channel, &current, &fetched_at)?;
            }
            self.conn.execute(
                "DELETE FROM sleep_sessions WHERE sleep_id = ?1",
                [&sleep_id],
            )?;
        }
        let versions = self.versions_of(&wanted.channel, device, wanted.span)?;
        for version in &versions {
            self.conn.execute(
                "UPDATE sleep_versions SET chosen = 0 WHERE id = ?1",
                [version.id],
            )?;
        }
        let latest = versions
            .iter()
            .all(|version| version.fetched_at <= wanted.fetched_at);
        if !latest {
            self.conn.execute(
                "UPDATE sleep_versions SET chosen = 1 WHERE id = ?1",
                [version_id],
            )?;
        }
        let content = &wanted.content;
        let session = &content.session;
        self.write_sleep_row(session, None)?;
        self.conn.execute(
            "UPDATE sleep_sessions
                SET rem_seconds = ?2, nap_total_seconds = ?3, resting_hr = ?4,
                    provider = CASE WHEN ?5 THEN ?6 ELSE provider END
              WHERE sleep_id = ?1",
            params![
                session.sleep_id,
                content.rem_seconds,
                content.nap_total_seconds,
                content.resting_hr,
                wanted.channel == "official",
                PROVIDER,
            ],
        )?;
        self.replace_sleep_nap_stages(&session.sleep_id, &content.nap_stages)?;
        days.insert(wake_day(session));
        for day in &days {
            self.refresh_resting_hr(session.device_id.as_deref(), day)?;
        }
        transaction.commit()?;
        note_content_change();
        Ok(Some(session.sleep_id.clone()))
    }

    /// 旧通道报文里的静息心率记到它那一段睡眠上，再按当天的主睡眠重定当天的值。
    /// 没写进库的那几段（已有更新的，或用户选定了别的版本）不参与。
    pub(super) fn attach_resting_hr(
        &self,
        raw_record_id: i64,
        sessions: &[SleepSession],
        metrics: &[DailyMetric],
    ) -> Result<()> {
        for metric in metrics.iter().filter(|m| m.metric == "resting_hr") {
            let Some(session) = slot_sleep(metric, sessions) else {
                continue;
            };
            self.conn
                .prepare_cached(
                    "UPDATE sleep_sessions SET resting_hr = ?1
                      WHERE sleep_id = ?2 AND raw_record_id = ?3",
                )?
                .execute(params![metric.value, session.sleep_id, raw_record_id])?;
            self.refresh_resting_hr(session.device_id.as_deref(), &metric.date)?;
        }
        Ok(())
    }

    /// 当天的静息心率取主睡眠（没被隐藏的最长一段）那一份。
    pub(super) fn refresh_resting_hr(&self, device_id: Option<&str>, date: &str) -> Result<()> {
        let main: Option<(f64, String, Option<i64>)> = self
            .conn
            .prepare_cached(
                "SELECT resting_hr, source_scope, raw_record_id FROM sleep_sessions s
                  WHERE sleep_id LIKE 'band:%' AND resting_hr IS NOT NULL
                    AND COALESCE(device_id, '') = COALESCE(?1, '')
                    AND date(end_time, 'localtime') = ?2
                    AND NOT EXISTS (SELECT 1 FROM sleep_hidden h
                                     WHERE h.sleep_id = s.sleep_id AND h.nap_start = '')
                  ORDER BY duration_minutes DESC, end_time DESC LIMIT 1",
            )?
            .query_row(params![device_id, date], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })
            .optional()?;
        let Some((value, scope, raw_record_id)) = main else {
            return Ok(());
        };
        let updated = self
            .conn
            .prepare_cached(
                "UPDATE daily_metrics SET value = ?1
                  WHERE metric = 'resting_hr' AND date = ?2 AND source_scope = ?3
                    AND (device_id IS NULL OR device_id = ?4)",
            )?
            .execute(params![value, date, scope, device_id])?;
        if updated == 0 {
            let metric = DailyMetric {
                date: date.to_string(),
                metric: "resting_hr".into(),
                value,
                unit: "bpm".into(),
                source_scope: parse_scope(&scope)?,
                device_id: device_id.map(str::to_string),
            };
            self.insert_daily_metric_with_raw(&metric, raw_record_id)?;
        }
        Ok(())
    }

    /// 隐藏或放回一段睡眠之后，它那天的静息心率跟着重定。
    pub(super) fn refresh_resting_hr_of(&self, sleep_id: &str) -> Result<()> {
        let Some(session) = self.sleep_session_as_stored(sleep_id)? else {
            return Ok(());
        };
        self.refresh_resting_hr(session.device_id.as_deref(), &wake_day(&session))
    }

    /// 库里和这段时间算同一次睡眠的行。
    fn same_sleep_rows(
        &self,
        channel: &str,
        device_id: Option<&str>,
        span: Span,
    ) -> Result<Vec<String>> {
        // 官方接口不带设备，按通道就够；旧通道一台表一套。
        let sql = format!(
            "SELECT sleep_id FROM sleep_sessions
              WHERE sleep_id LIKE ?1 || ':%'
                AND (?1 = 'official' OR COALESCE(device_id, '') = ?2)
                AND {}",
            same_sleep_sql("start_time", "end_time", "?3", "?4")
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let rows = stmt.query_map(
            params![
                channel,
                device_id.unwrap_or_default(),
                span.0.to_rfc3339(),
                span.1.to_rfc3339(),
            ],
            |row| row.get(0),
        )?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// 库里一段睡眠的完整内容，和它最后一次从云端取到的时间。
    fn stored_sleep_content(
        &self,
        sleep_id: &str,
    ) -> Result<Option<(SleepVersionContent, String)>> {
        let Some(session) = self.sleep_session_as_stored(sleep_id)? else {
            return Ok(None);
        };
        // 选定旧版之后这一行不再挂着报文，取到时间记在版本里。
        let (rem_seconds, nap_total_seconds, resting_hr, fetched_at) = self.conn.query_row(
            "SELECT s.rem_seconds, s.nap_total_seconds, s.resting_hr,
                    COALESCE(
                        (SELECT v.fetched_at FROM sleep_versions v
                          WHERE s.raw_record_id IS NULL AND s.sleep_id LIKE v.channel || ':%'
                            AND v.start_time = s.start_time AND v.end_time = s.end_time
                            AND v.device_id = COALESCE(s.device_id, '')),
                        (SELECT r.fetched_at FROM raw_records r WHERE r.id = s.raw_record_id),
                        s.synced_at, s.end_time)
               FROM sleep_sessions s WHERE s.sleep_id = ?1",
            [sleep_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;
        let mut stmt = self.conn.prepare_cached(
            "SELECT stage, start_time, end_time, raw_mode FROM sleep_nap_stages
              WHERE sleep_id = ?1 ORDER BY start_time, id",
        )?;
        let slices = stmt
            .query_map([sleep_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let nap_stages = slices
            .into_iter()
            .map(|(stage, start, end, raw_mode)| {
                Ok(SleepStageSlice {
                    stage,
                    start_time: parse_datetime(&start, "sleep_nap_stages.start_time")?,
                    end_time: parse_datetime(&end, "sleep_nap_stages.end_time")?,
                    raw_mode,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Some((
            SleepVersionContent {
                session,
                rem_seconds,
                nap_total_seconds,
                nap_stages,
                resting_hr,
            },
            fetched_at,
        )))
    }

    fn store_sleep_version(
        &self,
        channel: &str,
        content: &SleepVersionContent,
        fetched_at: &str,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sleep_versions(channel, device_id, start_time, end_time, fetched_at, content)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(channel, device_id, start_time, end_time) DO UPDATE SET
                fetched_at = excluded.fetched_at, content = excluded.content
              WHERE excluded.fetched_at >= sleep_versions.fetched_at",
            params![
                channel,
                content.session.device_id.as_deref().unwrap_or_default(),
                content.session.start_time.to_rfc3339(),
                content.session.end_time.to_rfc3339(),
                fetched_at,
                serde_json::to_string(content)?,
            ],
        )?;
        Ok(())
    }

    fn sleep_version(&self, id: i64) -> Result<Option<StoredVersion>> {
        Ok(self.read_versions("id = ?1", params![id])?.pop())
    }

    fn versions_of(
        &self,
        channel: &str,
        device_id: Option<&str>,
        span: Span,
    ) -> Result<Vec<StoredVersion>> {
        self.read_versions(
            &format!(
                "channel = ?1 AND device_id = ?2 AND {}",
                same_sleep_sql("start_time", "end_time", "?3", "?4")
            ),
            params![
                channel,
                device_id.unwrap_or_default(),
                span.0.to_rfc3339(),
                span.1.to_rfc3339(),
            ],
        )
    }

    fn read_versions(
        &self,
        filter: &str,
        values: &[&dyn rusqlite::ToSql],
    ) -> Result<Vec<StoredVersion>> {
        let mut stmt = self.conn.prepare_cached(&format!(
            "SELECT id, channel, device_id, start_time, end_time, fetched_at, content
               FROM sleep_versions WHERE {filter} ORDER BY fetched_at DESC, id DESC"
        ))?;
        let mut rows = stmt.query(values)?;
        let mut versions = Vec::new();
        while let Some(row) = rows.next()? {
            versions.push(StoredVersion {
                id: row.get(0)?,
                channel: row.get(1)?,
                device_id: row.get(2)?,
                span: (
                    parse_datetime(&row.get::<_, String>(3)?, "sleep_versions.start_time")?,
                    parse_datetime(&row.get::<_, String>(4)?, "sleep_versions.end_time")?,
                ),
                fetched_at: row.get(5)?,
                content: serde_json::from_str(&row.get::<_, String>(6)?)?,
            });
        }
        Ok(versions)
    }
}

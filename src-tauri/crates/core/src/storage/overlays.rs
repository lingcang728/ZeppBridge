//! 用户的数据清洗：隐藏误判的小睡、裁掉运动的头尾。
//!
//! 原始报文和已入库的行一行都不改。覆盖另存三张表（[`Database::ensure_overlay_schema`]），
//! 所有读取走叠加了覆盖的视图：
//!
//! * 睡眠：`sleep_sessions_shown` 在「旧通道给官方让位」之外再去掉隐藏的；小睡阶段片走
//!   `sleep_nap_stages_shown`。
//! * 运动：`workouts_visible` 把起止时间和能从序列重算的汇总换成裁剪后的值；逐秒、轨迹、
//!   暂停、分段、圈走各自的 `*_shown`。心率区间见 [`Database::workout_hr_zones`]。
//!
//! 撤销就是删覆盖行，读到的和原来逐字节一致。覆盖按 `sleep_id` / `workout_id` 关联，不挂外键：
//! 重放会先删后插派生行，外键会把用户的决定一起带走。重放或重拉写进新的序列以后
//! 重算裁剪的汇总（[`Database::refresh_workout_trim`]）。

use super::sleep_versions::same_sleep_sql;
use super::*;
use crate::contract::{NAP_GAP_SECONDS, TRIM_MIN_SECONDS};
use crate::decoder::{splits_from_cumulative_distance, WorkoutSample};

/// 裁剪时重算不出来、沿用整场记录的字段。输出里和裁剪标注一起给，读的人知道它们不是裁剪后的。
pub const TRIM_KEPT_FIELDS: [&str; 6] = [
    "calories",
    "training_load",
    "training_effect",
    "anaerobic_training_effect",
    "vo2max",
    "rpe",
];

/// 视图里换成裁剪值的汇总列，同名存在 `workout_trims`。
const TRIMMED_COLUMNS: [&str; 18] = [
    "start_time",
    "end_time",
    "distance_meters",
    "moving_seconds",
    "avg_hr",
    "max_hr",
    "min_hr",
    "total_steps",
    "elevation_gain_m",
    "elevation_loss_m",
    "max_altitude_m",
    "min_altitude_m",
    "avg_cadence_spm",
    "max_cadence_spm",
    "avg_cadence_rpm",
    "max_cadence_rpm",
    "avg_stride_cm",
    "sample_count",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutTrim {
    pub workout_id: String,
    pub start_time: String,
    pub end_time: String,
    pub trimmed_at: String,
    /// 裁剪前的值，撤销后回到这里。
    pub original_start_time: String,
    pub original_end_time: String,
    pub original_distance_m: Option<f64>,
    pub distance_m: Option<f64>,
    /// 见 [`TRIM_KEPT_FIELDS`]。
    pub kept_fields: Vec<String>,
}

impl WorkoutTrim {
    /// 交给 AI、导出和 MCP 的标注。
    pub fn export_json(&self) -> serde_json::Value {
        serde_json::json!({
            "trimmed_by_user": true,
            "trimmed_at": self.trimmed_at,
            "original_start_time": self.original_start_time,
            "original_end_time": self.original_end_time,
            "original_distance_meters": self.original_distance_m,
            "whole_recording_fields": self.kept_fields,
        })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum TrimOutcome {
    Applied(WorkoutTrim),
    WorkoutMissing,
    /// 起止不在这场运动里、没有剪掉任何东西，或剩下的太短。
    InvalidRange,
    /// 没有逐秒数据也没有轨迹，裁剪后的距离和配速无从算起。
    NoSeries,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HiddenSleep {
    pub sleep_id: String,
    /// 一天里的某一段小睡（官方通道的小睡挂在当晚名下）；整条睡眠记录时为空。
    pub nap_start: Option<String>,
    pub start_time: String,
    pub end_time: String,
    pub hidden_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HideSleepOutcome {
    Done,
    NotFound,
}

impl Database {
    /// v59 的表和视图。视图按内容比对，一样就不重写（每次启动都会走到这里）。
    pub(super) fn ensure_overlay_schema(&self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sleep_hidden (
                sleep_id TEXT NOT NULL,
                nap_start TEXT NOT NULL DEFAULT '',
                nap_end TEXT NOT NULL DEFAULT '',
                hidden_at TEXT NOT NULL,
                PRIMARY KEY (sleep_id, nap_start)
             );
             CREATE TABLE IF NOT EXISTS workout_trims (
                workout_id TEXT PRIMARY KEY,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                trimmed_at TEXT NOT NULL,
                distance_offset_m REAL NOT NULL DEFAULT 0,
                distance_meters REAL,
                moving_seconds INTEGER,
                avg_hr INTEGER,
                max_hr INTEGER,
                min_hr INTEGER,
                total_steps INTEGER,
                elevation_gain_m REAL,
                elevation_loss_m REAL,
                max_altitude_m REAL,
                min_altitude_m REAL,
                avg_cadence_spm REAL,
                max_cadence_spm REAL,
                avg_cadence_rpm REAL,
                max_cadence_rpm REAL,
                avg_stride_cm REAL,
                sample_count INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS workout_trim_splits (
                workout_id TEXT NOT NULL,
                split_index INTEGER NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                distance_m REAL NOT NULL,
                duration_seconds INTEGER NOT NULL,
                pace_min_per_km REAL,
                avg_hr INTEGER,
                max_hr INTEGER,
                elevation_gain_m REAL,
                elevation_loss_m REAL,
                partial INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (workout_id, split_index)
             );",
        )?;
        self.ensure_table_columns(
            "workout_fit_overrides",
            &[("sets_from_file", "INTEGER NOT NULL DEFAULT 0")],
        )?;
        // 两个通道记的是同一次睡眠时只显示官方那份；只擦到一点边的是两段不同的睡眠。
        self.ensure_view(
            "sleep_sessions_shown",
            &format!(
                "SELECT s.* FROM sleep_sessions s
                WHERE (s.provider = 'official'
                   OR NOT EXISTS (
                       SELECT 1 FROM sleep_sessions o
                       WHERE o.provider = 'official'
                         AND o.start_time < s.end_time AND o.end_time > s.start_time
                         AND {}))
                  AND NOT EXISTS (
                       SELECT 1 FROM sleep_hidden h WHERE h.sleep_id = s.sleep_id AND h.nap_start = '')",
                same_sleep_sql("o.start_time", "o.end_time", "s.start_time", "s.end_time")
            ),
        )?;
        self.ensure_view(
            "sleep_nap_stages_shown",
            "SELECT n.* FROM sleep_nap_stages n
                WHERE NOT EXISTS (
                       SELECT 1 FROM sleep_hidden h
                        WHERE h.sleep_id = n.sleep_id AND h.nap_start <> ''
                          AND n.start_time >= h.nap_start AND n.end_time <= h.nap_end)",
        )?;
        let workout_columns = self
            .table_columns("workouts")?
            .iter()
            .map(|column| {
                if TRIMMED_COLUMNS.contains(&column.as_str()) {
                    format!("CASE WHEN t.workout_id IS NULL THEN w.{column} ELSE t.{column} END AS {column}")
                } else {
                    format!("w.{column} AS {column}")
                }
            })
            .collect::<Vec<_>>()
            .join(", ");
        self.ensure_view(
            "workouts_visible",
            &format!(
                "SELECT {workout_columns} FROM workouts w LEFT JOIN workout_trims t ON t.workout_id = w.workout_id
                WHERE NOT EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = w.workout_id AND s.hidden = 1)"
            ),
        )?;
        let sample_columns = self
            .table_columns("workout_samples")?
            .iter()
            .map(|column| {
                if column == "distance_m" {
                    "CASE WHEN t.workout_id IS NULL THEN s.distance_m ELSE s.distance_m - t.distance_offset_m END AS distance_m".into()
                } else {
                    format!("s.{column} AS {column}")
                }
            })
            .collect::<Vec<_>>()
            .join(", ");
        self.ensure_view(
            "workout_samples_shown",
            &format!(
                "SELECT {sample_columns} FROM workout_samples s LEFT JOIN workout_trims t ON t.workout_id = s.workout_id
                WHERE t.workout_id IS NULL OR (s.timestamp >= t.start_time AND s.timestamp <= t.end_time)"
            ),
        )?;
        self.ensure_view(
            "route_points_shown",
            "SELECT r.* FROM route_points r LEFT JOIN workout_trims t ON t.workout_id = r.workout_id
                WHERE t.workout_id IS NULL OR (r.timestamp >= t.start_time AND r.timestamp <= t.end_time)",
        )?;
        self.ensure_view(
            "workout_pauses_shown",
            "SELECT p.id AS id, p.workout_id AS workout_id,
                    CASE WHEN t.workout_id IS NULL THEN p.start_time ELSE MAX(p.start_time, t.start_time) END AS start_time,
                    CASE WHEN t.workout_id IS NULL THEN p.end_time ELSE MIN(p.end_time, t.end_time) END AS end_time,
                    p.kind AS kind
               FROM workout_pauses p LEFT JOIN workout_trims t ON t.workout_id = p.workout_id
              WHERE t.workout_id IS NULL OR (p.start_time < t.end_time AND p.end_time > t.start_time)",
        )?;
        // 圈是手表当时记下的，裁到一半的圈不是一圈：只留完整落在里面的。
        self.ensure_view(
            "workout_laps_shown",
            "SELECT l.* FROM workout_laps l LEFT JOIN workout_trims t ON t.workout_id = l.workout_id
                WHERE t.workout_id IS NULL OR (l.start_time >= t.start_time AND l.end_time <= t.end_time)",
        )?;
        // 整公里分段要从新起点重切，不是从旧的里面挑。
        self.ensure_view(
            "workout_splits_shown",
            "SELECT workout_id, split_index, start_time, end_time, distance_m, duration_seconds,
                    pace_min_per_km, avg_hr, max_hr, elevation_gain_m, elevation_loss_m, partial
               FROM workout_splits s
              WHERE NOT EXISTS (SELECT 1 FROM workout_trims t WHERE t.workout_id = s.workout_id)
             UNION ALL
             SELECT workout_id, split_index, start_time, end_time, distance_m, duration_seconds,
                    pace_min_per_km, avg_hr, max_hr, elevation_gain_m, elevation_loss_m, partial
               FROM workout_trim_splits",
        )?;
        Ok(())
    }

    fn table_columns(&self, table: &str) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT name FROM pragma_table_info(?1) ORDER BY cid")?;
        let names = stmt
            .query_map([table], |row| row.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(names)
    }

    fn ensure_view(&self, name: &str, body: &str) -> Result<()> {
        let sql = format!("CREATE VIEW {name} AS {body}");
        let current: Option<String> = self
            .conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'view' AND name = ?1",
                [name],
                |row| row.get(0),
            )
            .optional()?;
        if current.as_deref() != Some(sql.as_str()) {
            self.conn
                .execute_batch(&format!("DROP VIEW IF EXISTS {name}; {sql};"))?;
        }
        Ok(())
    }

    // ---- 误判睡眠隐藏 ---------------------------------------------------------

    /// 隐藏或放回一条误判睡眠。`nap_start` 给了就是当晚名下那一段小睡（起点取它第一片阶段的起点），
    /// 没给就是整条睡眠记录（不限时长，原始报文不动，随时可放回）。调用方负责拿写锁。
    pub fn set_sleep_hidden(
        &self,
        sleep_id: &str,
        nap_start: Option<&str>,
        hidden: bool,
    ) -> Result<HideSleepOutcome> {
        // 界面传来的时间可能写成 `Z`，库里是 `+00:00`：按时刻比，不按字面比。
        let wanted = nap_start
            .map(|start| parse_datetime(start, "nap_start"))
            .transpose()?;
        if !hidden {
            let removed = self.conn.execute(
                "DELETE FROM sleep_hidden WHERE sleep_id = ?1
                    AND CASE WHEN ?2 = '' THEN nap_start = ''
                             ELSE nap_start <> '' AND julianday(nap_start) = julianday(?2) END",
                params![
                    sleep_id,
                    wanted.map(|at| at.to_rfc3339()).unwrap_or_default()
                ],
            )?;
            if removed > 0 {
                if wanted.is_none() {
                    self.refresh_resting_hr_of(sleep_id)?;
                }
                note_content_change();
                return Ok(HideSleepOutcome::Done);
            }
            return Ok(HideSleepOutcome::NotFound);
        }
        let range: Option<(String, String)> = match wanted {
            Some(wanted) => self.sleep_naps(sleep_id)?.into_iter().find(|(nap, _)| {
                parse_datetime(nap, "sleep_nap_stages.start_time").is_ok_and(|at| at == wanted)
            }),
            None => self
                .conn
                .query_row(
                    "SELECT start_time, end_time FROM sleep_sessions WHERE sleep_id = ?1",
                    [sleep_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?,
        };
        let Some((start, end)) = range else {
            return Ok(HideSleepOutcome::NotFound);
        };
        self.conn.execute(
            "INSERT INTO sleep_hidden(sleep_id, nap_start, nap_end, hidden_at) VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(sleep_id, nap_start) DO NOTHING",
            params![
                sleep_id,
                if wanted.is_some() { start.as_str() } else { "" },
                if wanted.is_some() { end.as_str() } else { "" },
                Utc::now().to_rfc3339(),
            ],
        )?;
        if wanted.is_none() {
            self.refresh_resting_hr_of(sleep_id)?;
        }
        note_content_change();
        Ok(HideSleepOutcome::Done)
    }

    /// 当晚名下的小睡：阶段片间隔不超过 [`NAP_GAP_SECONDS`] 算同一段（和界面的分组一致），返回各段的起止。
    pub fn sleep_naps(&self, sleep_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT start_time, end_time FROM sleep_nap_stages WHERE sleep_id = ?1 ORDER BY start_time, id",
        )?;
        let slices = stmt
            .query_map([sleep_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut naps: Vec<(String, String)> = Vec::new();
        for (start, end) in slices {
            if let Some(last) = naps.last_mut() {
                let gap = parse_datetime(&start, "sleep_nap_stages.start_time")?
                    - parse_datetime(&last.1, "sleep_nap_stages.end_time")?;
                if gap.num_seconds() <= NAP_GAP_SECONDS {
                    if end > last.1 {
                        last.1 = end;
                    }
                    continue;
                }
            }
            naps.push((start, end));
        }
        Ok(naps)
    }

    pub fn sleep_is_hidden(&self, sleep_id: &str) -> Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sleep_hidden WHERE sleep_id = ?1 AND nap_start = '')",
            [sleep_id],
            |row| row.get(0),
        )?)
    }

    /// 隐藏了哪些，最新的在前。放回入口和导出标注用它。
    pub fn hidden_sleep(&self) -> Result<Vec<HiddenSleep>> {
        let mut stmt = self.conn.prepare(
            "SELECT h.sleep_id, h.nap_start,
                    CASE WHEN h.nap_start = '' THEN s.start_time ELSE h.nap_start END,
                    CASE WHEN h.nap_start = '' THEN s.end_time ELSE h.nap_end END,
                    h.hidden_at
               FROM sleep_hidden h JOIN sleep_sessions s ON s.sleep_id = h.sleep_id
              ORDER BY 3 DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(HiddenSleep {
                sleep_id: row.get(0)?,
                nap_start: Some(row.get::<_, String>(1)?).filter(|start| !start.is_empty()),
                start_time: row.get(2)?,
                end_time: row.get(3)?,
                hidden_at: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// 隐藏的每一段归哪一天（本地日，按醒来算，与睡眠列表同口径）。
    pub(crate) fn hidden_sleep_days(&self) -> Result<Vec<String>> {
        Ok(self
            .hidden_sleep()?
            .iter()
            .filter_map(|item| parse_datetime(&item.end_time, "sleep_hidden.end").ok())
            .map(|at| at.with_timezone(&chrono::Local).date_naive().to_string())
            .collect())
    }

    /// 裁剪过的运动，按编号。列表一次取全，不逐条查。
    pub(super) fn workout_trims(&self) -> Result<std::collections::HashMap<String, WorkoutTrim>> {
        let mut stmt = self.conn.prepare("SELECT workout_id FROM workout_trims")?;
        let ids = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut trims = std::collections::HashMap::new();
        for id in ids {
            if let Some(trim) = self.workout_trim(&id)? {
                trims.insert(id, trim);
            }
        }
        Ok(trims)
    }

    // ---- 运动裁剪 ---------------------------------------------------------------

    /// 裁掉一场运动的头尾。起止都落在这场运动里，只留中间。再裁一次以原始起止为准。
    /// 调用方负责拿写锁。
    pub fn trim_workout(
        &self,
        workout_id: &str,
        start: DateTime<Utc>,
        end: DateTime<Utc>,
    ) -> Result<TrimOutcome> {
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT start_time, end_time FROM workouts WHERE workout_id = ?1
                    AND NOT EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = ?1 AND s.hidden = 1)",
                [workout_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((original_start, original_end)) = row else {
            return Ok(TrimOutcome::WorkoutMissing);
        };
        let original_start = parse_datetime(&original_start, "workouts.start_time")?;
        let original_end = parse_datetime(&original_end, "workouts.end_time")?;
        let start = start.max(original_start);
        let end = end.min(original_end);
        let cut = (start - original_start).num_seconds() + (original_end - end).num_seconds();
        if cut < 1 || (end - start).num_seconds() < TRIM_MIN_SECONDS {
            return Ok(TrimOutcome::InvalidRange);
        }
        let tx = self.conn.unchecked_transaction()?;
        self.conn.execute(
            "INSERT INTO workout_trims(workout_id, start_time, end_time, trimmed_at)
             VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(workout_id) DO UPDATE SET
                start_time = excluded.start_time, end_time = excluded.end_time,
                trimmed_at = excluded.trimmed_at",
            params![
                workout_id,
                start.to_rfc3339(),
                end.to_rfc3339(),
                Utc::now().to_rfc3339(),
            ],
        )?;
        if !self.refresh_workout_trim(workout_id)? {
            // 不提交：事务随 tx 丢弃回滚。
            return Ok(TrimOutcome::NoSeries);
        }
        let outcome = match self.workout_trim(workout_id)? {
            Some(trim) => TrimOutcome::Applied(trim),
            None => TrimOutcome::WorkoutMissing,
        };
        tx.commit()?;
        note_content_change();
        Ok(outcome)
    }

    /// 撤销裁剪。返回 `false` 表示本来就没有。
    pub fn remove_workout_trim(&self, workout_id: &str) -> Result<bool> {
        let tx = self.conn.unchecked_transaction()?;
        let removed = self.conn.execute(
            "DELETE FROM workout_trims WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.conn.execute(
            "DELETE FROM workout_trim_splits WHERE workout_id = ?1",
            [workout_id],
        )?;
        tx.commit()?;
        if removed > 0 {
            note_content_change();
        }
        Ok(removed > 0)
    }

    pub fn workout_trim(&self, workout_id: &str) -> Result<Option<WorkoutTrim>> {
        self.conn
            .query_row(
                "SELECT t.workout_id, t.start_time, t.end_time, t.trimmed_at,
                        w.start_time, w.end_time, w.distance_meters, t.distance_meters
                   FROM workout_trims t JOIN workouts w ON w.workout_id = t.workout_id
                  WHERE t.workout_id = ?1",
                [workout_id],
                |row| {
                    Ok(WorkoutTrim {
                        workout_id: row.get(0)?,
                        start_time: row.get(1)?,
                        end_time: row.get(2)?,
                        trimmed_at: row.get(3)?,
                        original_start_time: row.get(4)?,
                        original_end_time: row.get(5)?,
                        original_distance_m: row.get(6)?,
                        distance_m: row.get(7)?,
                        kept_fields: TRIM_KEPT_FIELDS.map(str::to_owned).to_vec(),
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    /// 这场运动的序列刚换过（同步、重放、.fit 修正）就重算裁剪后的汇总和分段。
    /// 没有裁剪、或者范围里一点序列都没有时不动已有的值，返回 `false`。
    pub(super) fn refresh_workout_trim(&self, workout_id: &str) -> Result<bool> {
        let range: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT start_time, end_time FROM workout_trims WHERE workout_id = ?1",
                [workout_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((start, end)) = range else {
            return Ok(false);
        };
        let samples = self.samples_between(workout_id, &start, &end)?;
        let route = self.route_between(workout_id, &start, &end)?;
        if samples.len() < 2 && route.len() < 2 {
            return Ok(false);
        }
        let start_at = parse_datetime(&start, "workout_trims.start_time")?;
        let end_at = parse_datetime(&end, "workout_trims.end_time")?;

        // 距离：手表自己的累计距离优先，从裁剪起点之前最后一个读数算起；没有就按轨迹量。
        let baseline: Option<f64> = self
            .conn
            .query_row(
                "SELECT distance_m FROM workout_samples
                  WHERE workout_id = ?1 AND timestamp <= ?2 AND distance_m IS NOT NULL
                  ORDER BY timestamp DESC LIMIT 1",
                params![workout_id, start],
                |row| row.get(0),
            )
            .optional()?;
        let measured: Vec<(i64, f64)> = samples
            .iter()
            .filter_map(|s| Some((s.timestamp.timestamp(), s.distance_m?)))
            .collect();
        let offset = baseline
            .or(measured.first().map(|(_, metres)| *metres))
            .unwrap_or(0.0);
        let distance = match measured.last() {
            Some((_, last)) if measured.len() >= 2 => Some((last - offset).max(0.0)),
            _ if route.len() >= 2 => Some(route_length(&route)),
            _ => None,
        };
        let cumulative: BTreeMap<i64, f64> = if measured.len() >= 2 {
            measured.iter().map(|(t, m)| (*t, m - offset)).collect()
        } else {
            BTreeMap::new()
        };
        let splits = splits_from_cumulative_distance(&samples, &cumulative);

        let paused = self.paused_seconds_between(workout_id, start_at, end_at)?;
        let moving = ((end_at - start_at).num_seconds() - paused).max(0);
        let hr: Vec<f64> = positive(samples.iter().map(|s| s.heart_rate.map(f64::from)));
        let cadence = positive(samples.iter().map(|s| s.cadence));
        let stride = positive(samples.iter().map(|s| s.stride_cm));
        let altitude: Vec<f64> = if samples.iter().any(|s| s.altitude_m.is_some()) {
            samples.iter().filter_map(|s| s.altitude_m).collect()
        } else {
            route.iter().filter_map(|p| p.altitude).collect()
        };
        let (gain, loss) = climb(&altitude);
        // 骑行的踏频和跑步的步频分两列存；原记录用哪一列就写哪一列。
        let rpm: bool = self
            .conn
            .query_row(
                "SELECT avg_cadence_rpm IS NOT NULL OR max_cadence_rpm IS NOT NULL
                   FROM workouts WHERE workout_id = ?1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or(false);
        let mean_cadence = mean(&cadence);
        let max_cadence = fold(&cadence, f64::max);
        self.conn.execute(
            "UPDATE workout_trims SET
                distance_offset_m = ?2, distance_meters = ?3, moving_seconds = ?4,
                avg_hr = ?5, max_hr = ?6, min_hr = ?7, total_steps = NULL,
                elevation_gain_m = ?8, elevation_loss_m = ?9,
                max_altitude_m = ?10, min_altitude_m = ?11,
                avg_cadence_spm = ?12, max_cadence_spm = ?13,
                avg_cadence_rpm = ?14, max_cadence_rpm = ?15,
                avg_stride_cm = ?16, sample_count = ?17
              WHERE workout_id = ?1",
            params![
                workout_id,
                offset,
                distance,
                moving,
                mean(&hr).map(|v| v.round() as i64),
                fold(&hr, f64::max).map(|v| v as i64),
                fold(&hr, f64::min).map(|v| v as i64),
                (altitude.len() >= 2).then_some(gain),
                (altitude.len() >= 2).then_some(loss),
                fold(&altitude, f64::max),
                fold(&altitude, f64::min),
                (!rpm).then_some(mean_cadence).flatten(),
                (!rpm).then_some(max_cadence).flatten(),
                rpm.then_some(mean_cadence).flatten(),
                rpm.then_some(max_cadence).flatten(),
                mean(&stride),
                samples.len() as i64,
            ],
        )?;
        self.conn.execute(
            "DELETE FROM workout_trim_splits WHERE workout_id = ?1",
            [workout_id],
        )?;
        let mut insert = self.conn.prepare_cached(
            "INSERT INTO workout_trim_splits
                (workout_id, split_index, start_time, end_time, distance_m, duration_seconds,
                 pace_min_per_km, avg_hr, max_hr, elevation_gain_m, elevation_loss_m, partial)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        )?;
        for split in &splits {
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
                split.partial,
            ])?;
        }
        Ok(true)
    }

    fn samples_between(&self, id: &str, start: &str, end: &str) -> Result<Vec<WorkoutSample>> {
        let mut stmt = self.conn.prepare(
            "SELECT timestamp, heart_rate, speed, pace, cadence, stride, altitude, distance_m
               FROM workout_samples
              WHERE workout_id = ?1 AND timestamp >= ?2 AND timestamp <= ?3 ORDER BY timestamp",
        )?;
        let mut rows = stmt.query(params![id, start, end])?;
        let mut samples = Vec::new();
        while let Some(row) = rows.next()? {
            samples.push(WorkoutSample {
                timestamp: parse_datetime(&row.get::<_, String>(0)?, "workout_samples.timestamp")?,
                heart_rate: row.get(1)?,
                speed: row.get(2)?,
                pace: row.get(3)?,
                cadence: row.get(4)?,
                stride_cm: row.get(5)?,
                altitude_m: row.get(6)?,
                power_watts: None,
                ground_contact_ms: None,
                vertical_oscillation_mm: None,
                vertical_ratio_pct: None,
                equivalent_pace_s_per_km: None,
                distance_m: row.get(7)?,
            });
        }
        Ok(samples)
    }

    fn route_between(&self, id: &str, start: &str, end: &str) -> Result<Vec<TrimPoint>> {
        let mut stmt = self.conn.prepare(
            "SELECT latitude, longitude, altitude, segment_start FROM route_points
              WHERE workout_id = ?1 AND timestamp >= ?2 AND timestamp <= ?3 ORDER BY timestamp, id",
        )?;
        let rows = stmt.query_map(params![id, start, end], |row| {
            Ok(TrimPoint {
                latitude: row.get(0)?,
                longitude: row.get(1)?,
                altitude: row.get(2)?,
                segment_start: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// 范围内暂停的总秒数。重叠的暂停只算一次。
    fn paused_seconds_between(
        &self,
        id: &str,
        start: DateTime<Utc>,
        end: DateTime<Utc>,
    ) -> Result<i64> {
        let mut stmt = self.conn.prepare(
            "SELECT start_time, end_time FROM workout_pauses WHERE workout_id = ?1 ORDER BY start_time",
        )?;
        let mut rows = stmt.query([id])?;
        let mut total = 0;
        let mut covered = start;
        while let Some(row) = rows.next()? {
            let from = parse_datetime(&row.get::<_, String>(0)?, "workout_pauses.start_time")?;
            let to = parse_datetime(&row.get::<_, String>(1)?, "workout_pauses.end_time")?;
            let from = from.max(covered);
            let to = to.min(end);
            if to > from {
                total += (to - from).num_seconds();
                covered = to;
            }
        }
        Ok(total)
    }

    /// 裁剪过的运动按区间边界从逐秒心率重数；`None` 表示没裁剪，用云端的。
    pub(super) fn trimmed_hr_zones(
        &self,
        workout_id: &str,
        cloud: &[HeartRateZoneBucket],
    ) -> Result<Option<Vec<HeartRateZoneBucket>>> {
        if cloud.is_empty() || self.workout_trim(workout_id)?.is_none() {
            return Ok(None);
        }
        let mut zones: Vec<HeartRateZoneBucket> = cloud
            .iter()
            .map(|zone| HeartRateZoneBucket {
                seconds: 0,
                ..zone.clone()
            })
            .collect();
        let mut stmt = self.conn.prepare(
            "SELECT heart_rate, COUNT(*) FROM workout_samples_shown
              WHERE workout_id = ?1 AND heart_rate > 0 GROUP BY heart_rate",
        )?;
        let mut rows = stmt.query([workout_id])?;
        while let Some(row) = rows.next()? {
            let (hr, seconds): (i32, i64) = (row.get(0)?, row.get(1)?);
            let slot = zones
                .iter()
                .position(|zone| hr <= zone.upper_bound_bpm)
                .unwrap_or(zones.len() - 1);
            zones[slot].seconds += seconds;
        }
        Ok(Some(zones))
    }

    /// 同上，批量：只动裁剪过的那几场。
    pub(crate) fn apply_trimmed_hr_zones(
        &self,
        zones: &mut HashMap<String, Vec<HeartRateZoneBucket>>,
    ) -> Result<()> {
        let mut stmt = self.conn.prepare("SELECT workout_id FROM workout_trims")?;
        let trimmed = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for id in trimmed {
            if let Some(cloud) = zones.get(&id) {
                if let Some(recounted) = self.trimmed_hr_zones(&id, cloud)? {
                    zones.insert(id, recounted);
                }
            }
        }
        Ok(())
    }
}

struct TrimPoint {
    latitude: f64,
    longitude: f64,
    altitude: Option<f64>,
    segment_start: bool,
}

/// 轨迹长度（米）。断开的两段之间不连线。
fn route_length(route: &[TrimPoint]) -> f64 {
    const EARTH_RADIUS_M: f64 = 6_371_000.0;
    route
        .windows(2)
        .filter(|pair| !pair[1].segment_start)
        .map(|pair| {
            let (a, b) = (&pair[0], &pair[1]);
            let (lat1, lat2) = (a.latitude.to_radians(), b.latitude.to_radians());
            let half_lat = ((lat2 - lat1) / 2.0).sin();
            let half_lng = ((b.longitude - a.longitude).to_radians() / 2.0).sin();
            let h = half_lat * half_lat + lat1.cos() * lat2.cos() * half_lng * half_lng;
            2.0 * EARTH_RADIUS_M * h.sqrt().min(1.0).asin()
        })
        .sum()
}

/// 爬升和下降（米）。抬升不到 1 米的起伏当成噪声，和整公里分段同一个门槛。
fn climb(altitude: &[f64]) -> (f64, f64) {
    let (mut gain, mut loss) = (0.0, 0.0);
    let Some(mut anchor) = altitude.first().copied() else {
        return (0.0, 0.0);
    };
    for &value in altitude {
        let delta = value - anchor;
        if delta.abs() >= 1.0 {
            if delta > 0.0 {
                gain += delta;
            } else {
                loss -= delta;
            }
            anchor = value;
        }
    }
    (gain, loss)
}

fn positive(values: impl Iterator<Item = Option<f64>>) -> Vec<f64> {
    values
        .flatten()
        .filter(|value| value.is_finite() && *value > 0.0)
        .collect()
}

fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

fn fold(values: &[f64], pick: fn(f64, f64) -> f64) -> Option<f64> {
    values.iter().copied().reduce(pick)
}

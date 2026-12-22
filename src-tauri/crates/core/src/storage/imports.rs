//! 导入的运动落库、列出、整批撤销（批次 7，读文件在 `crate::import`）。
//!
//! 一次导入是一批（`import_batches`），每条导入的运动在 `workout_imports` 里记着它来自哪一批、
//! 哪种来源。运动行本身写进 `workouts`（`raw_record_id` 为空，重放不碰），序列走和云端明细
//! 同一个 `replace_workout_series`。
//!
//! 去重：本机已经有一条起点相差两分钟以内且时间重叠的运动（云端同步来的，或者上一批导入的），就不再
//! 导入——Apple 健康里多半就有 Zepp 同步过去的那一份。同一批里重复的也只留一条。带力量组的运动只和
//! 力量训练算重复：同一刻开始的跑步（热身那段跑步机）不是它的另一份。
//!
//! 训记另有两条规则（[`ImportOptions`]）：重叠的是上一批训记导入的同一次训练，就用这次的换掉它
//! （训记里改过组数、重量后重导要能更新）；用户勾了「补进手表记录」时，和手表力量训练重叠的那次训练
//! 不另建一条，而是把组补进手表那条（`strength_overlay`），手表的心率和汇总不动。只和跑步之类的
//! 运动重叠时照常另建一条：组补到那上面，力量进步页数不到。

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

use super::strength_progress::IS_STRENGTH;
use super::Database;
use crate::import::{ImportSource, ParsedActivity, ParsedFile};
use crate::models::error::Result;
use crate::models::{SourceScope, Workout};

/// 起点相差这么多秒以内算同一次运动。
pub const DUPLICATE_WINDOW_SECONDS: i64 = 120;

/// 补组时，两次运动重叠的时长至少占较短那次的这么多，才算同一次训练（训记和手表常常不是同一刻按开始）。
pub(super) const SAME_SESSION_MIN_OVERLAP: f64 = 0.5;

/// 和本机已有运动重叠时怎么办。默认（文件导入）一律当重复跳过。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ImportOptions {
    /// 重叠的是同一来源上一批导入的，用这次的换掉（同一个运动编号，打分、备注都留着）。
    pub refresh_same_source: bool,
    /// 重叠的是手表 / 云端的运动，把这次的力量组补进那一条，不另建一条运动。
    pub fill_overlapping_strength: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ImportReport {
    /// 一条都没加进来（全是重复或读不懂）时没有批次。
    pub batch_id: Option<i64>,
    pub added: usize,
    pub duplicates: usize,
    pub unreadable: usize,
    /// 补进来的健康数据条数（样本 + 日值 + 睡眠，只有 unstrap 备份有；本机已有的不算）。
    pub health_added: usize,
    /// 换掉了几条上一批导入的同一次运动（算在 `added` 里）。
    pub refreshed: usize,
    /// 把组补进了几条手表运动（算在 `added` 里）。
    pub filled: usize,
    /// 没拉下来的日期数（只有训记这种按天联网拉的来源有）；这几天下次重导会补上。
    pub failed_days: usize,
}

/// 一次导入的运动和本机已有的哪条撞上了。
enum Overlap {
    None,
    Duplicate,
    /// 同一来源上一批导入的，换掉它。
    Refresh(String),
    /// 手表 / 云端的运动，把组补进去。
    Fill(String),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ImportBatch {
    pub id: i64,
    pub source: String,
    pub file_name: Option<String>,
    pub imported_at: String,
    pub added: i64,
    pub duplicates: i64,
    pub unreadable: i64,
    pub health_added: i64,
    /// 撤销过的批次留一行记录（什么时候撤的），运动已经删掉。
    pub undone_at: Option<String>,
    /// 这一批运动的起止日期（还在库里的那些）。
    pub first_start: Option<String>,
    pub last_start: Option<String>,
}

impl Database {
    /// 把读好的一份文件落库成一批。调用方负责拿写锁。
    pub fn import_activities(
        &self,
        source: ImportSource,
        file_name: Option<&str>,
        parsed: ParsedFile,
        now: DateTime<Utc>,
    ) -> Result<ImportReport> {
        self.import_activities_with(source, file_name, parsed, ImportOptions::default(), now)
    }

    /// 同上，按 `options` 处理和本机已有运动重叠的那些。
    pub fn import_activities_with(
        &self,
        source: ImportSource,
        file_name: Option<&str>,
        parsed: ParsedFile,
        options: ImportOptions,
        now: DateTime<Utc>,
    ) -> Result<ImportReport> {
        let health = parsed.health.unwrap_or_default();
        let mut activities = parsed.activities;
        activities.sort_by_key(|activity| activity.start_time);
        let mut fresh: Vec<ParsedActivity> = Vec::new();
        let mut refresh: Vec<(String, ParsedActivity)> = Vec::new();
        let mut fill: Vec<(String, ParsedActivity)> = Vec::new();
        let mut duplicates = 0;
        for activity in activities {
            let in_batch = fresh
                .iter()
                .rev()
                .take_while(|previous| {
                    (activity.start_time - previous.start_time)
                        .num_seconds()
                        .abs()
                        <= DUPLICATE_WINDOW_SECONDS
                })
                .any(|previous| {
                    activity.start_time < previous.end_time
                        && previous.start_time < activity.end_time
                });
            let claimed = |id: &str| {
                refresh
                    .iter()
                    .chain(fill.iter())
                    .any(|(taken, _)| taken == id)
            };
            match self.overlap_of(source, &activity, options, in_batch)? {
                Overlap::None => fresh.push(activity),
                Overlap::Refresh(id) if !claimed(&id) => refresh.push((id, activity)),
                Overlap::Fill(id) if !claimed(&id) => fill.push((id, activity)),
                _ => duplicates += 1,
            }
        }
        let touched = fresh.len() + refresh.len() + fill.len();
        let nothing = || ImportReport {
            batch_id: None,
            added: 0,
            duplicates,
            unreadable: parsed.unreadable,
            health_added: 0,
            refreshed: 0,
            filled: 0,
            failed_days: 0,
        };
        if touched == 0 && health.is_empty() {
            return Ok(nothing());
        }

        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let written = (|| -> Result<(i64, usize)> {
            self.conn.execute(
                "INSERT INTO import_batches(source, file_name, imported_at, added, duplicates, unreadable)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    source.as_str(),
                    file_name,
                    now.to_rfc3339(),
                    touched as i64,
                    duplicates as i64,
                    parsed.unreadable as i64
                ],
            )?;
            let batch_id = self.conn.last_insert_rowid();
            for (index, activity) in fresh.iter().enumerate() {
                let workout_id = format!("import-{batch_id}-{}", index + 1);
                self.insert_workout(&imported_workout(&workout_id, activity, now))?;
                if let Some(decoded) = &activity.decoded {
                    self.replace_workout_series(&workout_id, decoded)?;
                }
                self.conn.execute(
                    "INSERT INTO workout_imports(workout_id, batch_id, source, name) VALUES(?1, ?2, ?3, ?4)",
                    params![workout_id, batch_id, source.as_str(), activity.name],
                )?;
            }
            // 换掉上一批的同一次运动：编号不变（打分、备注、改过的类型都跟着它），归到这一批。
            for (workout_id, activity) in &refresh {
                let mut workout = imported_workout(workout_id, activity, now);
                workout.user_override = self.conn.query_row(
                    "SELECT workout_type_override FROM workouts WHERE workout_id = ?1",
                    [workout_id],
                    |row| row.get(0),
                )?;
                self.insert_workout(&workout)?;
                match &activity.decoded {
                    Some(decoded) => self.replace_workout_series(workout_id, decoded)?,
                    None => self.replace_workout_series(
                        workout_id,
                        &crate::decoder::DecodedWorkout::default(),
                    )?,
                }
                self.conn.execute(
                    "UPDATE workout_imports SET batch_id = ?2, name = ?3 WHERE workout_id = ?1",
                    params![workout_id, batch_id, activity.name],
                )?;
            }
            for (workout_id, activity) in &fill {
                let sets = activity
                    .decoded
                    .as_ref()
                    .map(|decoded| decoded.strength_sets.as_slice())
                    .unwrap_or_default();
                self.put_strength_overlay(workout_id, batch_id, source.as_str(), sets, now)?;
            }
            self.settle_strength_logs()?;
            let health = self.insert_imported_health(batch_id, &health, now)?;
            self.conn.execute(
                "UPDATE import_batches SET health_added = ?2 WHERE id = ?1",
                params![batch_id, health.total() as i64],
            )?;
            Ok((batch_id, health.total()))
        })();
        match written {
            // 运动全是重复、健康数据本机也都有：什么都没加，不留空批次。
            Ok((_, 0)) if touched == 0 => {
                self.conn.execute_batch("ROLLBACK;")?;
                Ok(nothing())
            }
            Ok((batch_id, health_added)) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(ImportReport {
                    batch_id: Some(batch_id),
                    added: touched,
                    duplicates,
                    unreadable: parsed.unreadable,
                    health_added,
                    refreshed: refresh.len(),
                    filled: fill.len(),
                    failed_days: 0,
                })
            }
            Err(error) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(error)
            }
        }
    }

    /// 这次导入的运动和本机哪条撞上了、该怎么办。
    fn overlap_of(
        &self,
        source: ImportSource,
        activity: &ParsedActivity,
        options: ImportOptions,
        in_batch: bool,
    ) -> Result<Overlap> {
        if in_batch {
            return Ok(Overlap::Duplicate);
        }
        let (start, end) = (activity.start_time, activity.end_time);
        if options.refresh_same_source {
            let previous: Option<String> = self
                .conn
                .query_row(
                    "SELECT w.workout_id FROM workouts w
                     JOIN workout_imports i ON i.workout_id = w.workout_id AND i.source = ?4
                     WHERE ABS(julianday(w.start_time) - julianday(?1)) * 86400 <= ?2
                       AND julianday(w.end_time) > julianday(?1)
                       AND julianday(w.start_time) < julianday(?3)
                     ORDER BY ABS(julianday(w.start_time) - julianday(?1)) LIMIT 1",
                    params![
                        start.to_rfc3339(),
                        DUPLICATE_WINDOW_SECONDS,
                        end.to_rfc3339(),
                        source.as_str()
                    ],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(id) = previous {
                return Ok(Overlap::Refresh(id));
            }
        }
        let has_sets = activity
            .decoded
            .as_ref()
            .is_some_and(|decoded| !decoded.strength_sets.is_empty());
        if options.fill_overlapping_strength && has_sets {
            // 重叠最长、且至少占较短那次一半的那条手表力量训练。跑步重叠得再长也不选：
            // 组补到跑步上，详情页看得到，力量进步页却不数。
            let watch: Option<String> = self
                .conn
                .query_row(
                    &format!(
                        "SELECT workout_id FROM (
                        SELECT w.workout_id,
                               (MIN(julianday(w.end_time), julianday(?2))
                                 - MAX(julianday(w.start_time), julianday(?1))) AS overlap,
                               MIN(julianday(w.end_time) - julianday(w.start_time),
                                   julianday(?2) - julianday(?1)) AS shorter
                        FROM workouts w
                        WHERE julianday(w.end_time) > julianday(?1)
                          AND julianday(w.start_time) < julianday(?2)
                          AND NOT EXISTS(SELECT 1 FROM workout_imports i WHERE i.workout_id = w.workout_id)
                          AND {IS_STRENGTH}
                     )
                     WHERE shorter > 0 AND overlap >= shorter * ?3
                     ORDER BY overlap DESC LIMIT 1"
                    ),
                    params![start.to_rfc3339(), end.to_rfc3339(), SAME_SESSION_MIN_OVERLAP],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(id) = watch {
                return Ok(Overlap::Fill(id));
            }
        }
        Ok(if self.has_workout_near(start, end, has_sets)? {
            Overlap::Duplicate
        } else {
            Overlap::None
        })
    }

    /// `strength_only`：带力量组的那次只和力量训练算重复。
    fn has_workout_near(
        &self,
        start: DateTime<Utc>,
        end: DateTime<Utc>,
        strength_only: bool,
    ) -> Result<bool> {
        let kind = if strength_only {
            format!("AND {IS_STRENGTH}")
        } else {
            String::new()
        };
        // start_time 存的是 RFC 3339；按 julianday 比，时区写法不同也能比。
        // 手工录入自己建的那条不挡导入：导进来以后录入的组会归到它上面（`strength_log`）。
        Ok(self.conn.query_row(
            &format!(
                "SELECT EXISTS(SELECT 1 FROM workouts w
                WHERE ABS(julianday(w.start_time) - julianday(?1)) * 86400 <= ?2
                AND julianday(w.end_time) > julianday(?1)
                AND julianday(w.start_time) < julianday(?3) {kind}
                AND NOT EXISTS(SELECT 1 FROM workout_imports i
                                WHERE i.workout_id = w.workout_id AND i.source = 'manual'))"
            ),
            params![
                start.to_rfc3339(),
                DUPLICATE_WINDOW_SECONDS,
                end.to_rfc3339()
            ],
            |row| row.get(0),
        )?)
    }

    /// 撤销一批：删掉这一批的运动和它们的序列、它补进来的健康数据，批次留一行「什么时候撤的」。
    /// 返回删了几条运动。
    pub fn undo_import_batch(&self, batch_id: i64, now: DateTime<Utc>) -> Result<usize> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let done = (|| -> Result<(usize, Vec<String>)> {
            let ids: Vec<String> = {
                let mut stmt = self
                    .conn
                    .prepare("SELECT workout_id FROM workout_imports WHERE batch_id = ?1")?;
                let rows = stmt.query_map([batch_id], |row| row.get(0))?;
                rows.collect::<std::result::Result<_, _>>()?
            };
            for id in &ids {
                self.delete_local_workout(id)?;
            }
            self.delete_imported_health(batch_id)?;
            self.drop_strength_overlays_for_batch(batch_id)?;
            self.settle_strength_logs()?;
            self.pause_unstrap_folder_for(batch_id)?;
            let photos = self.drop_food_batch(batch_id)?.unwrap_or_default();
            self.conn.execute(
                "UPDATE import_batches SET undone_at = ?2 WHERE id = ?1 AND undone_at IS NULL",
                params![batch_id, now.to_rfc3339()],
            )?;
            Ok((ids.len(), photos))
        })();
        match done {
            Ok((count, photos)) => {
                self.conn.execute_batch("COMMIT;")?;
                if let Some(dir) = self.data_dir() {
                    super::food_photos::remove_photo_files(&dir, &photos);
                }
                Ok(count)
            }
            Err(error) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(error)
            }
        }
    }

    /// 整条删掉一条只在本机有的运动（导入的，或手工录入建的）和挂在它上面的一切。
    pub(super) fn delete_local_workout(&self, id: &str) -> Result<()> {
        for table in [
            "workout_samples",
            "route_points",
            "workout_pauses",
            "workout_splits",
            "workout_laps",
            "workout_strength_sets",
            "workout_hr_zones",
            "workout_local_state",
            "workout_trims",
            "workout_trim_splits",
            "workout_annotations",
            "workout_feedback",
            "workout_fit_overrides",
            "workout_detail_requests",
            "workout_detail_fetch_attempts",
            "workout_imports",
            "workouts",
        ] {
            self.conn
                .execute(&format!("DELETE FROM {table} WHERE workout_id = ?1"), [id])?;
        }
        Ok(())
    }

    /// 全部导入批次，新的在前。
    pub fn import_batches(&self) -> Result<Vec<ImportBatch>> {
        let mut stmt = self.conn.prepare(
            "SELECT b.id, b.source, b.file_name, b.imported_at, b.added, b.duplicates, b.unreadable,
                    b.health_added, b.undone_at, MIN(w.start_time), MAX(w.start_time)
             FROM import_batches b
             LEFT JOIN workout_imports i ON i.batch_id = b.id
             LEFT JOIN workouts w ON w.workout_id = i.workout_id
             -- 手动录入的体重、力量训练一次一批，各自在录入的地方管，不进导入记录。
             WHERE b.source <> 'manual'
             GROUP BY b.id ORDER BY b.id DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ImportBatch {
                id: row.get(0)?,
                source: row.get(1)?,
                file_name: row.get(2)?,
                imported_at: row.get(3)?,
                added: row.get(4)?,
                duplicates: row.get(5)?,
                unreadable: row.get(6)?,
                health_added: row.get(7)?,
                undone_at: row.get(8)?,
                first_start: row.get(9)?,
                last_start: row.get(10)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// 导入的运动各自来自哪里（`workout_id` → `gpx` / `fit` / `strava` / `apple_health`），列表上标来源用。
    pub fn workout_import_sources(&self) -> Result<Vec<(String, String)>> {
        let mut stmt = self
            .conn
            .prepare("SELECT workout_id, source FROM workout_imports")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

pub(super) fn imported_workout(
    workout_id: &str,
    activity: &ParsedActivity,
    now: DateTime<Utc>,
) -> Workout {
    let route = activity
        .decoded
        .as_ref()
        .map_or(0, |decoded| decoded.route.len());
    let samples = activity
        .decoded
        .as_ref()
        .map_or(0, |decoded| decoded.samples.len());
    Workout {
        workout_id: workout_id.to_string(),
        workout_type: activity.sport.clone(),
        normalized_type: activity.sport.clone(),
        type_source: "imported".to_string(),
        user_override: None,
        effective_type: activity.sport.clone(),
        custom_label: None,
        start_time: activity.start_time,
        end_time: activity.end_time,
        distance_meters: activity.distance_m,
        calories: activity.calories,
        avg_hr: activity.avg_hr,
        max_hr: activity.max_hr,
        training_load: None,
        vo2max: None,
        min_hr: None,
        total_steps: None,
        moving_seconds: activity.moving_seconds,
        elevation_gain_m: activity.elevation_gain_m,
        elevation_loss_m: None,
        max_altitude_m: None,
        min_altitude_m: None,
        training_effect: None,
        anaerobic_training_effect: None,
        rpe: None,
        avg_cadence_spm: None,
        max_cadence_spm: None,
        avg_stride_cm: None,
        avg_cadence_rpm: None,
        max_cadence_rpm: None,
        gear_id: None,
        hr_zones: Vec::new(),
        source_scope: SourceScope::Device,
        device_id: None,
        // 导入的时间，不是云端拉取时间——导入的运动从来没经过云端。
        synced_at: Some(now),
        gps_available: route > 0,
        sample_count: samples as i64,
        zepp_source: None,
        zepp_type: None,
        local_trim: None,
        sport_title: None,
        memo: None,
        swim: None,
        cloud_summary: None,
        heart_rate_recovery: None,
    }
}

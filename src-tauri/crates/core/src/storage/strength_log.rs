//! 手工录入的力量训练和训练模板（`strength_logs` / `strength_templates`，v69）。
//!
//! 一次训练只出现一遍：
//!
//! * 同一时间本机已经有一条力量训练（手表同步来的，或者从文件、训记导入的）时，录入的组写到那一条上，
//!   和训记补组一样盖在云端的组上面，心率、时长、汇总都是那条自己的，原始报文一个字不动；
//! * 没有的话自己建一条 `strength-log-<id>`，登记成导入的运动（来源 `manual`），保留期清理、
//!   明细队列因此都不碰它；
//! * 归到哪条不是录入时定死的。手表记录晚到、被清理、改成别的运动类型时，写入运动的那些地方会调
//!   [`Database::settle_strength_logs`] 重新归并一次。
//!
//! 判断「同一次」用的是重叠时长：至少占较短那次的一半，手表和手工录入常常不是同一刻开始。

use chrono::{DateTime, Duration, NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use super::imports::{imported_workout, SAME_SESSION_MIN_OVERLAP};
use super::strength_progress::IS_STRENGTH;
use super::{note_content_change, Database};
use crate::decoder::strength::{resolve_strength_action, LB_TO_KG, STRENGTH_MUSCLE_GROUPS};
use crate::decoder::strength_catalog::{
    read_any_catalog_cache, StrengthCatalogCache, STRENGTH_CATALOG_EXPORT_LANG,
};
use crate::import::xunji::{action_code_for, catalog};
use crate::import::ParsedActivity;
use crate::models::error::Result;
use crate::models::StrengthSetRow;
use crate::strength_pose::{exercise_look, ExerciseLook, NOT_AN_EXERCISE};
use crate::strength_progress::is_self_weight;

/// 手工录入在 `workout_imports` / `import_batches` 里的来源。
pub const MANUAL_SOURCE: &str = "manual";

const MAX_SETS: usize = 200;
const MAX_SESSION_HOURS: i64 = 12;
const MAX_REPS: i32 = 1_000;
const MAX_WEIGHT: f64 = 1_000.0;
const MAX_SET_SECONDS: i64 = 4 * 3_600;
const MAX_NAME_CHARS: usize = 60;
const MAX_TEMPLATE_EXERCISES: usize = 40;
const MAX_TEMPLATES: i64 = 60;
/// 「最近做过」往回看多少场。
const RECENT_WORKOUTS: usize = 20;

/// Zepp 编号表里 42–58 是肌肉的名字（「胸大肌」），不是动作。
const MUSCLE_ONLY: std::ops::RangeInclusive<i32> = 42..=58;

/// 界面交过来的一组。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StrengthLogSet {
    /// Zepp 动作编号；自己起名的动作和训记的动作给负数，编号按名字重算。
    pub action_code: i32,
    #[serde(default)]
    pub exercise_name: Option<String>,
    /// 自己起名的动作练哪里；目录里有的以目录为准。
    #[serde(default)]
    pub muscle_group: Option<String>,
    #[serde(default)]
    pub reps: i32,
    #[serde(default)]
    pub weight_value: Option<f64>,
    /// `kg` / `lb`。
    pub weight_unit: String,
    #[serde(default)]
    pub duration_seconds: Option<i64>,
    #[serde(default)]
    pub bodyweight: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StrengthLogInput {
    /// 改已有的那次；`None` 是新的一次。
    pub id: Option<i64>,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub sets: Vec<StrengthLogSet>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StrengthLog {
    pub id: i64,
    pub start_time: String,
    pub end_time: String,
    /// 这次训练显示在哪条运动上。
    pub workout_id: String,
    /// 记到了已有的手表或导入记录上，没有另建一条。
    pub merged: bool,
    pub sets: Vec<StrengthSetRow>,
}

/// 那一天已经在库里的一条力量训练（不含手工录入自己建的）。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StrengthDayWorkout {
    pub workout_id: String,
    pub start_time: String,
    pub end_time: String,
    /// 导入来源；`None` 是手表同步来的。
    pub source: Option<String>,
    pub sets: usize,
    /// 已经有一次手工录入记在上面。
    pub log_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StrengthLogDay {
    pub logs: Vec<StrengthLog>,
    pub workouts: Vec<StrengthDayWorkout>,
}

/// 模板里的一个动作：上次用的每一组照样留着，套用时当默认值。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StrengthTemplateExercise {
    pub sets: Vec<StrengthLogSet>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StrengthTemplate {
    pub id: i64,
    pub name: String,
    pub exercises: Vec<StrengthTemplateExercise>,
    pub updated_at: String,
}

/// 可以选的一个动作。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StrengthExercise {
    pub action_code: i32,
    pub exercise_key: Option<String>,
    /// Zepp 的英文名，或训记的中文名。
    pub exercise_name: Option<String>,
    /// 用户自己起的名字。
    pub alias: Option<String>,
    pub muscle_group: Option<String>,
    pub secondary_muscle_groups: Vec<String>,
    pub self_weight: bool,
    /// 只有中文名（来自训记的动作表），别的界面语言不列。
    pub chinese_only: bool,
    #[serde(flatten)]
    pub look: ExerciseLook,
}

/// 最近练过的一个动作和那次的每一组。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RecentStrengthExercise {
    pub exercise: StrengthExercise,
    pub start_time: String,
    pub sets: Vec<StrengthSetRow>,
}

/// 这次录入为什么不收。界面按 [`Self::code`] 出文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StrengthLogRejected {
    Empty,
    Time,
    Future,
    Exercise,
    Range,
    /// 和另一次手工录入的时间重叠。
    Overlap,
    Missing,
    TemplateName,
    TooManyTemplates,
}

impl StrengthLogRejected {
    pub fn code(self) -> &'static str {
        match self {
            Self::Empty => "err.strength_log.empty",
            Self::Time => "err.strength_log.time",
            Self::Future => "err.strength_log.future",
            Self::Exercise => "err.strength_log.exercise",
            Self::Range => "err.strength_log.range",
            Self::Overlap => "err.strength_log.overlap",
            Self::Missing => "err.strength_log.missing",
            Self::TemplateName => "err.strength_log.template_name",
            Self::TooManyTemplates => "err.strength_log.templates_full",
        }
    }
}

type Outcome<T> = std::result::Result<T, StrengthLogRejected>;

struct LogRow {
    id: i64,
    start: String,
    end: String,
    sets_json: String,
    attached_to: Option<String>,
    original_json: Option<String>,
    batch_id: i64,
}

impl LogRow {
    const COLUMNS: &'static str =
        "id, start_time, end_time, sets_json, attached_to, original_json, batch_id";

    fn read(row: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            start: row.get(1)?,
            end: row.get(2)?,
            sets_json: row.get(3)?,
            attached_to: row.get(4)?,
            original_json: row.get(5)?,
            batch_id: row.get(6)?,
        })
    }

    fn own_workout(&self) -> String {
        own_workout(self.id)
    }

    fn sets(&self) -> Result<Vec<StrengthSetRow>> {
        Ok(serde_json::from_str(&self.sets_json)?)
    }

    fn open(self) -> Result<StrengthLog> {
        Ok(StrengthLog {
            id: self.id,
            sets: self.sets()?,
            merged: self.attached_to.is_some(),
            workout_id: match &self.attached_to {
                Some(id) => id.clone(),
                None => self.own_workout(),
            },
            start_time: self.start,
            end_time: self.end,
        })
    }
}

fn own_workout(id: i64) -> String {
    format!("strength-log-{id}")
}

fn is_muscle(group: &str) -> bool {
    STRENGTH_MUSCLE_GROUPS.contains(&group)
}

/// 校验一组并补上动作目录里的键和肌群。
fn check_set(
    set: &StrengthLogSet,
    cache: Option<&StrengthCatalogCache>,
) -> Outcome<StrengthSetRow> {
    let timed = set.duration_seconds.filter(|seconds| *seconds > 0);
    if !(0..=MAX_REPS).contains(&set.reps)
        || timed.is_some_and(|seconds| seconds > MAX_SET_SECONDS)
        || set
            .weight_value
            .is_some_and(|weight| !weight.is_finite() || !(0.0..=MAX_WEIGHT).contains(&weight))
        || !matches!(set.weight_unit.as_str(), "kg" | "lb")
    {
        return Err(StrengthLogRejected::Range);
    }
    if set.reps == 0 && timed.is_none() {
        return Err(StrengthLogRejected::Empty);
    }
    // 0 不是重量：没填就是没填。
    let weight = set.weight_value.filter(|weight| *weight > 0.0);
    let mut row = StrengthSetRow {
        set_index: 0,
        action_code: set.action_code,
        exercise_key: None,
        muscle_group: None,
        reps: set.reps,
        weight_value: weight,
        weight_unit: set.weight_unit.clone(),
        weight_kg: weight.map(|value| {
            if set.weight_unit == "lb" {
                (value * LB_TO_KG * 1_000.0).round() / 1_000.0
            } else {
                value
            }
        }),
        duration_ms: timed.map(|seconds| seconds * 1_000),
        avg_hr: None,
        calories_kcal: None,
        exercise_name: None,
        secondary_muscle_groups: Vec::new(),
        bodyweight: set.bodyweight.then_some(true),
    };
    if set.action_code < 0 {
        let name = set.exercise_name.as_deref().map(str::trim).unwrap_or("");
        if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
            return Err(StrengthLogRejected::Exercise);
        }
        if set.muscle_group.as_deref().is_some_and(|g| !is_muscle(g)) {
            return Err(StrengthLogRejected::Exercise);
        }
        row.action_code = action_code_for(name);
        row.exercise_name = Some(name.to_string());
        row.muscle_group = set.muscle_group.clone();
        catalog::enrich(&mut row);
        return Ok(row);
    }
    if NOT_AN_EXERCISE.contains(&set.action_code) || MUSCLE_ONLY.contains(&set.action_code) {
        return Err(StrengthLogRejected::Exercise);
    }
    let (key, muscle) = resolve_strength_action(set.action_code);
    let listed = cache.and_then(|cache| {
        cache
            .actions
            .iter()
            .find(|action| action.action_code == set.action_code)
    });
    if key.is_none() && listed.is_none() {
        return Err(StrengthLogRejected::Exercise);
    }
    row.exercise_key = key.map(str::to_string);
    row.muscle_group = muscle
        .map(str::to_string)
        .or_else(|| listed.and_then(|action| action.primary_groups.first().cloned()));
    Ok(row)
}

impl Database {
    /// 存一次手工录入的训练：新的，或改已有的那次。
    pub fn save_strength_log(
        &self,
        input: &StrengthLogInput,
        now: DateTime<Utc>,
    ) -> Result<Outcome<StrengthLog>> {
        if input.sets.is_empty() {
            return Ok(Err(StrengthLogRejected::Empty));
        }
        let length = input.end - input.start;
        if length < Duration::minutes(1) || length > Duration::hours(MAX_SESSION_HOURS) {
            return Ok(Err(StrengthLogRejected::Time));
        }
        if input.end > now + Duration::minutes(5) {
            return Ok(Err(StrengthLogRejected::Future));
        }
        if input.sets.len() > MAX_SETS {
            return Ok(Err(StrengthLogRejected::Range));
        }
        let cache = self.data_dir().and_then(|dir| read_any_catalog_cache(&dir));
        let mut sets = Vec::with_capacity(input.sets.len());
        for (index, set) in input.sets.iter().enumerate() {
            match check_set(set, cache.as_ref()) {
                Ok(row) => sets.push(StrengthSetRow {
                    set_index: index as i32 + 1,
                    ..row
                }),
                Err(rejected) => return Ok(Err(rejected)),
            }
        }
        let sets_json = serde_json::to_string(&sets)?;
        let (start, end) = (input.start.to_rfc3339(), input.end.to_rfc3339());

        let tx = self.conn.unchecked_transaction()?;
        let overlaps: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM strength_logs
              WHERE id IS NOT ?3 AND julianday(start_time) < julianday(?2)
                AND julianday(end_time) > julianday(?1))",
            params![start, end, input.id],
            |row| row.get(0),
        )?;
        if overlaps {
            return Ok(Err(StrengthLogRejected::Overlap));
        }
        let id = match input.id {
            Some(id) => {
                let changed = self.conn.execute(
                    "UPDATE strength_logs SET start_time = ?2, end_time = ?3, sets_json = ?4, updated_at = ?5
                      WHERE id = ?1",
                    params![id, start, end, sets_json, now.to_rfc3339()],
                )?;
                if changed == 0 {
                    return Ok(Err(StrengthLogRejected::Missing));
                }
                id
            }
            None => {
                self.conn.execute(
                    "INSERT INTO import_batches(source, file_name, imported_at, added, duplicates, unreadable)
                     VALUES(?1, NULL, ?2, 1, 0, 0)",
                    params![MANUAL_SOURCE, now.to_rfc3339()],
                )?;
                self.conn.execute(
                    "INSERT INTO strength_logs(start_time, end_time, sets_json, batch_id, created_at, updated_at)
                     VALUES(?1, ?2, ?3, ?4, ?5, ?5)",
                    params![
                        start,
                        end,
                        sets_json,
                        self.conn.last_insert_rowid(),
                        now.to_rfc3339()
                    ],
                )?;
                self.conn.last_insert_rowid()
            }
        };
        let Some(row) = self.strength_log_row(id)? else {
            return Ok(Err(StrengthLogRejected::Missing));
        };
        self.place_strength_log(&row, true)?;
        // 改了时间可能让出原来那条手表记录，别的录入也许正该归过去。
        self.settle_strength_logs()?;
        let Some(saved) = self.strength_log_row(id)? else {
            return Ok(Err(StrengthLogRejected::Missing));
        };
        tx.commit()?;
        note_content_change();
        Ok(Ok(saved.open()?))
    }

    /// 删掉一次手工录入：记在手表那条上的，放回它原来的组；自己建的那条整条删掉。
    pub fn delete_strength_log(&self, id: i64, now: DateTime<Utc>) -> Result<bool> {
        let Some(row) = self.strength_log_row(id)? else {
            return Ok(false);
        };
        let tx = self.conn.unchecked_transaction()?;
        self.release_strength_target(&row)?;
        self.conn
            .execute("DELETE FROM strength_logs WHERE id = ?1", [id])?;
        self.delete_local_workout(&row.own_workout())?;
        self.conn.execute(
            "UPDATE import_batches SET undone_at = ?2 WHERE id = ?1",
            params![row.batch_id, now.to_rfc3339()],
        )?;
        self.settle_strength_logs()?;
        tx.commit()?;
        note_content_change();
        Ok(true)
    }

    /// 那一天（按这台电脑的时区）录入过的训练，和已经在库里的力量训练。
    pub fn strength_log_day(&self, day: NaiveDate) -> Result<StrengthLogDay> {
        let logs = {
            let mut stmt = self.conn.prepare(&format!(
                "SELECT {} FROM strength_logs WHERE date(start_time, 'localtime') = ?1 ORDER BY start_time",
                LogRow::COLUMNS
            ))?;
            let rows = stmt.query_map([day.to_string()], LogRow::read)?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        let mut stmt = self.conn.prepare(&format!(
            "SELECT w.workout_id, w.start_time, w.end_time, i.source,
                    (SELECT COUNT(*) FROM workout_strength_sets s WHERE s.workout_id = w.workout_id),
                    (SELECT l.id FROM strength_logs l WHERE l.attached_to = w.workout_id)
               FROM workouts_visible w
               LEFT JOIN workout_imports i ON i.workout_id = w.workout_id
              WHERE date(w.start_time, 'localtime') = ?1 AND {IS_STRENGTH}
                AND COALESCE(i.source, '') <> ?2
              ORDER BY w.start_time"
        ))?;
        let rows = stmt.query_map(params![day.to_string(), MANUAL_SOURCE], |row| {
            Ok(StrengthDayWorkout {
                workout_id: row.get(0)?,
                start_time: row.get(1)?,
                end_time: row.get(2)?,
                source: row.get(3)?,
                sets: row.get::<_, i64>(4)?.max(0) as usize,
                log_id: row.get(5)?,
            })
        })?;
        Ok(StrengthLogDay {
            logs: logs
                .into_iter()
                .map(LogRow::open)
                .collect::<Result<Vec<_>>>()?,
            workouts: rows.collect::<std::result::Result<_, _>>()?,
        })
    }

    fn strength_log_row(&self, id: i64) -> Result<Option<LogRow>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {} FROM strength_logs WHERE id = ?1",
                    LogRow::COLUMNS
                ),
                [id],
                LogRow::read,
            )
            .optional()?)
    }

    /// 运动有增减之后，把每次录入重新归到该在的那条上。没有手工录入时只多一次查询；不自己开事务。
    pub(super) fn settle_strength_logs(&self) -> Result<()> {
        let rows = {
            let mut stmt = self.conn.prepare_cached(&format!(
                "SELECT {} FROM strength_logs ORDER BY id",
                LogRow::COLUMNS
            ))?;
            let rows = stmt.query_map([], LogRow::read)?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        for row in rows {
            self.place_strength_log(&row, false)?;
        }
        Ok(())
    }

    /// `rewrite`：这次录入本身改过，归属没变也要重写。
    fn place_strength_log(&self, row: &LogRow, rewrite: bool) -> Result<()> {
        let target = self.strength_target(row)?;
        if target == row.attached_to {
            return match target {
                Some(id) if rewrite => self.write_strength_sets(&id, &row.sets()?),
                None if rewrite || !self.workout_exists(&row.own_workout())? => {
                    self.write_own_workout(row)
                }
                _ => Ok(()),
            };
        }
        self.release_strength_target(row)?;
        let Some(target) = target else {
            self.conn.execute(
                "UPDATE strength_logs SET attached_to = NULL, original_json = NULL WHERE id = ?1",
                [row.id],
            )?;
            return self.write_own_workout(row);
        };
        self.conn.execute(
            "UPDATE strength_logs SET attached_to = ?2, original_json = ?3 WHERE id = ?1",
            params![
                row.id,
                target,
                serde_json::to_string(&self.stored_strength_sets(&target)?)?
            ],
        )?;
        self.write_strength_sets(&target, &row.sets()?)?;
        // 手表记录晚到时，已经写在自己那条上的打分和备注跟过去；那边已经有的不覆盖。
        let own = row.own_workout();
        for table in ["workout_feedback", "workout_annotations"] {
            self.conn.execute(
                &format!("UPDATE OR IGNORE {table} SET workout_id = ?2 WHERE workout_id = ?1"),
                params![own, target],
            )?;
        }
        self.delete_local_workout(&own)
    }

    /// 这次训练该记在哪条已有的运动上。已经归好的只要还对得上就不换（哪怕用户把那条藏了起来）；
    /// 新归的只看没隐藏的，手表的优先于导入的，再看重叠多少。
    fn strength_target(&self, row: &LogRow) -> Result<Option<String>> {
        // 起点先按文本缩到前后一天内，走得到索引；时区写法不同也不会差出一天去。
        let near = |time: &str, days: i64| -> Result<String> {
            Ok(
                (super::util::parse_datetime(time, "strength_logs")? + Duration::days(days))
                    .to_rfc3339(),
            )
        };
        let select = |table: &str, filter: &str| {
            format!(
                "SELECT workout_id FROM (
                    SELECT w.workout_id, i.workout_id IS NOT NULL AS imported,
                           (MIN(julianday(w.end_time), julianday(?2))
                             - MAX(julianday(w.start_time), julianday(?1))) AS overlap,
                           MIN(julianday(w.end_time) - julianday(w.start_time),
                               julianday(?2) - julianday(?1)) AS shorter
                      FROM {table} w
                      LEFT JOIN workout_imports i ON i.workout_id = w.workout_id
                     WHERE w.start_time BETWEEN ?4 AND ?5
                       AND COALESCE(i.source, '') <> '{MANUAL_SOURCE}'
                       AND {IS_STRENGTH} AND {filter}
                 )
                 WHERE shorter > 0 AND overlap >= shorter * ?3
                 ORDER BY imported, overlap DESC, workout_id LIMIT 1"
            )
        };
        let find = |table: &str, filter: &str, bound: &dyn rusqlite::ToSql| {
            self.conn
                .prepare_cached(&select(table, filter))?
                .query_row(
                    params![
                        row.start,
                        row.end,
                        SAME_SESSION_MIN_OVERLAP,
                        near(&row.start, -2)?,
                        near(&row.end, 2)?,
                        bound
                    ],
                    |found| found.get::<_, String>(0),
                )
                .optional()
                .map_err(crate::models::error::ZeppBridgeError::from)
        };
        if let Some(current) = &row.attached_to {
            if let Some(kept) = find("workouts", "w.workout_id = ?6", current)? {
                return Ok(Some(kept));
            }
        }
        find(
            "workouts_visible",
            "NOT EXISTS(SELECT 1 FROM strength_logs l
                         WHERE l.attached_to = w.workout_id AND l.id <> ?6)",
            &row.id,
        )
    }

    /// 把占着的那条运动还回去：放回它原来的组。
    fn release_strength_target(&self, row: &LogRow) -> Result<()> {
        let (Some(target), Some(original)) = (&row.attached_to, &row.original_json) else {
            return Ok(());
        };
        if !self.workout_exists(target)? {
            return Ok(());
        }
        let original: Vec<StrengthSetRow> = serde_json::from_str(original)?;
        self.write_strength_sets(target, &original)
    }

    fn write_strength_sets(&self, workout_id: &str, sets: &[StrengthSetRow]) -> Result<()> {
        self.conn.execute(
            "DELETE FROM workout_strength_sets WHERE workout_id = ?1",
            [workout_id],
        )?;
        self.insert_strength_sets(workout_id, sets)
    }

    fn write_own_workout(&self, row: &LogRow) -> Result<()> {
        let id = row.own_workout();
        let activity = ParsedActivity {
            sport: "strength".into(),
            start_time: super::util::parse_datetime(&row.start, "strength_logs.start_time")?,
            end_time: super::util::parse_datetime(&row.end, "strength_logs.end_time")?,
            distance_m: None,
            moving_seconds: None,
            calories: None,
            avg_hr: None,
            max_hr: None,
            elevation_gain_m: None,
            decoded: None,
            name: None,
        };
        let mut workout = imported_workout(&id, &activity, Utc::now());
        workout.user_override = self
            .conn
            .query_row(
                "SELECT type_override FROM workout_local_state WHERE workout_id = ?1",
                [&id],
                |found| found.get(0),
            )
            .optional()?
            .flatten();
        self.insert_workout(&workout)?;
        self.conn.execute(
            "INSERT OR IGNORE INTO workout_imports(workout_id, batch_id, source, name) VALUES(?1, ?2, ?3, NULL)",
            params![id, row.batch_id, MANUAL_SOURCE],
        )?;
        self.write_strength_sets(&id, &row.sets()?)
    }

    /// 刚往 `workout_id` 写完它自己的组（云端的、或训记补的）之后调：有录入记在上面就把那些组记成
    /// 「原来的」，再把录入的盖上去。
    pub(super) fn reapply_strength_log(&self, workout_id: &str) -> Result<()> {
        let found: Option<(i64, String)> = self
            .conn
            .prepare_cached("SELECT id, sets_json FROM strength_logs WHERE attached_to = ?1")?
            .query_row([workout_id], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;
        let Some((id, sets)) = found else {
            return Ok(());
        };
        self.conn.execute(
            "UPDATE strength_logs SET original_json = ?2 WHERE id = ?1",
            params![
                id,
                serde_json::to_string(&self.stored_strength_sets(workout_id)?)?
            ],
        )?;
        self.write_strength_sets(workout_id, &serde_json::from_str::<Vec<_>>(&sets)?)
    }

    /// 盖着手工录入时，那条运动自己的组。
    pub(super) fn sets_under_strength_log(
        &self,
        workout_id: &str,
    ) -> Result<Option<Vec<StrengthSetRow>>> {
        let original: Option<Option<String>> = self
            .conn
            .query_row(
                "SELECT original_json FROM strength_logs WHERE attached_to = ?1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(match original.flatten() {
            Some(json) => Some(serde_json::from_str(&json)?),
            None => None,
        })
    }

    /// 这条运动显示的组是用户自己给的（手工录入，或训记补进来的），不是云端那份：
    /// 不能再按云端的逐组汇总去对齐，否则动作和次数又被换回去。
    pub(super) fn has_local_strength_sets(&self, workout_id: &str) -> Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM strength_logs WHERE attached_to = ?1)
                 OR EXISTS(SELECT 1 FROM workout_strength_overlays WHERE workout_id = ?1)",
            [workout_id],
            |row| row.get(0),
        )?)
    }

    pub fn strength_templates(&self) -> Result<Vec<StrengthTemplate>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, items_json, updated_at FROM strength_templates ORDER BY updated_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (id, name, items, updated_at) = row?;
            out.push(StrengthTemplate {
                id,
                name,
                exercises: serde_json::from_str(&items)?,
                updated_at,
            });
        }
        Ok(out)
    }

    /// 存一个模板；给了 `id` 就是覆盖那一个。返回编号。
    pub fn save_strength_template(
        &self,
        id: Option<i64>,
        name: &str,
        exercises: &[StrengthTemplateExercise],
        now: DateTime<Utc>,
    ) -> Result<Outcome<i64>> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
            return Ok(Err(StrengthLogRejected::TemplateName));
        }
        if exercises.is_empty() || exercises.iter().any(|exercise| exercise.sets.is_empty()) {
            return Ok(Err(StrengthLogRejected::Empty));
        }
        if exercises.len() > MAX_TEMPLATE_EXERCISES
            || exercises.iter().map(|e| e.sets.len()).sum::<usize>() > MAX_SETS
        {
            return Ok(Err(StrengthLogRejected::Range));
        }
        let cache = self.data_dir().and_then(|dir| read_any_catalog_cache(&dir));
        for set in exercises.iter().flat_map(|exercise| &exercise.sets) {
            if let Err(rejected) = check_set(set, cache.as_ref()) {
                return Ok(Err(rejected));
            }
        }
        let items = serde_json::to_string(exercises)?;
        if let Some(id) = id {
            let changed = self.conn.execute(
                "UPDATE strength_templates SET name = ?2, items_json = ?3, updated_at = ?4 WHERE id = ?1",
                params![id, name, items, now.to_rfc3339()],
            )?;
            return Ok(if changed == 0 {
                Err(StrengthLogRejected::Missing)
            } else {
                Ok(id)
            });
        }
        let count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM strength_templates", [], |row| {
                    row.get(0)
                })?;
        if count >= MAX_TEMPLATES {
            return Ok(Err(StrengthLogRejected::TooManyTemplates));
        }
        self.conn.execute(
            "INSERT INTO strength_templates(name, items_json, created_at, updated_at) VALUES(?1, ?2, ?3, ?3)",
            params![name, items, now.to_rfc3339()],
        )?;
        Ok(Ok(self.conn.last_insert_rowid()))
    }

    pub fn delete_strength_template(&self, id: i64) -> Result<bool> {
        Ok(self
            .conn
            .execute("DELETE FROM strength_templates WHERE id = ?1", [id])?
            > 0)
    }

    /// 能选的全部动作：Zepp 的（有联网目录就用全的），加上训记动作表里 Zepp 没有的中文动作。
    pub fn strength_exercises(&self) -> Result<Vec<StrengthExercise>> {
        let cache = self.data_dir().and_then(|dir| read_any_catalog_cache(&dir));
        let mut out: Vec<StrengthExercise> = Vec::new();
        let mut seen = HashSet::new();
        for (code, _, _) in crate::decoder::strength::STRENGTH_ACTION_CATALOG {
            if !NOT_AN_EXERCISE.contains(&code) && !MUSCLE_ONLY.contains(&code) {
                seen.insert(code);
                out.push(describe_exercise(code, None, cache.as_ref()));
            }
        }
        for action in cache.iter().flat_map(|cache| &cache.actions) {
            let code = action.action_code;
            // 拉伸、放松不是力量动作：Zepp 把它们也放在这份目录里。
            let warm_up = ["stretch", "relax", "release", "massage"]
                .iter()
                .any(|word| action.name.to_lowercase().contains(word));
            if !NOT_AN_EXERCISE.contains(&code)
                && !MUSCLE_ONLY.contains(&code)
                && !warm_up
                && seen.insert(code)
            {
                out.push(describe_exercise(code, None, cache.as_ref()));
            }
        }
        for (name, muscle, secondary) in catalog::own_exercises() {
            out.push(StrengthExercise {
                action_code: action_code_for(name),
                exercise_key: None,
                exercise_name: Some(name.to_string()),
                alias: None,
                muscle_group: Some(muscle.to_string()),
                secondary_muscle_groups: secondary.iter().map(|g| g.to_string()).collect(),
                self_weight: false,
                chinese_only: true,
                look: exercise_look(name),
            });
        }
        self.apply_exercise_aliases(&mut out)?;
        Ok(out)
    }

    /// 最近练过的动作，新的在前，各带那次的每一组。手表记的、导入的、手工录的都算。
    pub fn recent_strength_exercises(&self, limit: usize) -> Result<Vec<RecentStrengthExercise>> {
        let workouts: Vec<(String, String)> = {
            let mut stmt = self.conn.prepare(&format!(
                "SELECT w.workout_id, w.start_time FROM workouts_visible w
                  WHERE {IS_STRENGTH} ORDER BY w.start_time DESC LIMIT ?1"
            ))?;
            let rows = stmt.query_map([RECENT_WORKOUTS as i64], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        let cache = self.data_dir().and_then(|dir| read_any_catalog_cache(&dir));
        let mut out: Vec<RecentStrengthExercise> = Vec::new();
        for (workout_id, start_time) in workouts {
            let Some(detail) = self.load_workout_strength(&workout_id)? else {
                continue;
            };
            let from = out.len();
            for set in detail.sets {
                let code = set.action_code;
                if code == -1
                    || NOT_AN_EXERCISE.contains(&code)
                    || MUSCLE_ONLY.contains(&code)
                    || out[..from]
                        .iter()
                        .any(|seen| seen.exercise.action_code == code)
                {
                    continue;
                }
                match out[from..]
                    .iter_mut()
                    .find(|seen| seen.exercise.action_code == code)
                {
                    Some(seen) => seen.sets.push(set),
                    None => out.push(RecentStrengthExercise {
                        exercise: describe_exercise(code, Some(&set), cache.as_ref()),
                        start_time: start_time.clone(),
                        sets: vec![set],
                    }),
                }
            }
            if out.len() >= limit {
                break;
            }
        }
        out.truncate(limit);
        let mut exercises: Vec<StrengthExercise> =
            out.iter().map(|recent| recent.exercise.clone()).collect();
        self.apply_exercise_aliases(&mut exercises)?;
        for (recent, exercise) in out.iter_mut().zip(exercises) {
            recent.exercise = exercise;
        }
        Ok(out)
    }

    /// 套上用户在力量进步里给动作改过的名字和主练部位。
    fn apply_exercise_aliases(&self, exercises: &mut [StrengthExercise]) -> Result<()> {
        for local in self.strength_action_locals()? {
            for exercise in exercises
                .iter_mut()
                .filter(|exercise| exercise.action_code == local.action_code)
            {
                exercise.alias.clone_from(&local.alias);
                if let Some(group) = &local.muscle_group {
                    exercise.secondary_muscle_groups.retain(|g| g != group);
                    exercise.muscle_group = Some(group.clone());
                }
            }
        }
        Ok(())
    }
}

/// 一个编号是什么动作。`set` 是逐组记录里的那一组，负数编号只有它知道名字。
fn describe_exercise(
    code: i32,
    set: Option<&StrengthSetRow>,
    cache: Option<&StrengthCatalogCache>,
) -> StrengthExercise {
    let (key, muscle) = resolve_strength_action(code);
    let listed = cache.and_then(|cache| {
        cache
            .actions
            .iter()
            .find(|action| action.action_code == code)
    });
    let english = listed
        .filter(|_| cache.is_some_and(|cache| cache.lang == STRENGTH_CATALOG_EXPORT_LANG))
        .map(|action| action.name.clone());
    let name = set
        .filter(|_| code < 0)
        .and_then(|set| set.exercise_name.clone())
        .or(english);
    let muscle_group = muscle
        .map(str::to_string)
        .or_else(|| listed.and_then(|action| action.primary_groups.first().cloned()))
        .or_else(|| set.and_then(|set| set.muscle_group.clone()));
    let mut secondary = listed
        .map(|action| action.secondary_groups.clone())
        .or_else(|| set.map(|set| set.secondary_muscle_groups.clone()))
        .unwrap_or_default();
    secondary.retain(|group| Some(group) != muscle_group.as_ref());
    // 目录里的名字可能是别的语言，编号表里的键永远是英文。
    let look = exercise_look(
        key.or(name.as_deref())
            .or(listed.map(|action| action.name.as_str()))
            .unwrap_or_default(),
    );
    StrengthExercise {
        action_code: code,
        exercise_key: key.map(str::to_string),
        exercise_name: name,
        alias: None,
        muscle_group,
        secondary_muscle_groups: secondary,
        self_weight: is_self_weight(code, listed.and_then(|action| action.self_weight))
            || set.is_some_and(|set| set.bodyweight == Some(true)),
        chinese_only: false,
        look,
    }
}

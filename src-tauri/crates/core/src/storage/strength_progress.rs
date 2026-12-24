//! 力量进步的取数：哪些运动、每一组、动作是什么。算法在 [`crate::strength_progress`]。
//!
//! 只认 `workouts_visible`（隐藏的、去重掉的不算）。逐组记录和详情页走同一个
//! `build_strength_workout_detail`：在 Zepp App 里改过动作和次数的，这里看到的也是改过的。

use super::*;
use crate::decoder::strength::{build_strength_workout_detail, resolve_strength_action};
use crate::decoder::strength_catalog::{
    enrich_strength_detail, read_any_catalog_cache, StrengthCatalogCache,
    STRENGTH_CATALOG_EXPORT_LANG,
};
use crate::strength_progress::{
    build, is_self_weight, ActionInfo, SessionFact, SetFact, StrengthProgress, Window,
};

/// 动作编号到「它是什么」，本地修正已经套上。
pub(super) type StrengthActions = BTreeMap<i32, ActionInfo>;

/// 哪些运动算力量训练（别名 `w`）。训记补组选目标也用它：补到这之外的运动上，进步页就数不到。
pub(super) const IS_STRENGTH: &str =
    "(COALESCE(w.workout_type_override, w.workout_type) = 'strength' OR w.zepp_type = 52)";

impl Database {
    /// 力量进步。`days` 为空 = 全部历史；`today` 按这台电脑的日历。
    pub fn strength_progress(
        &self,
        days: Option<u32>,
        today: NaiveDate,
    ) -> Result<StrengthProgress> {
        self.strength_progress_in(Window::last(days, today))
    }

    /// 任意时间窗的力量进步。纪录看到时间窗结束为止的全部历史。
    pub fn strength_progress_in(&self, window: Window) -> Result<StrengthProgress> {
        let (sessions, actions) = self.strength_facts(window.end)?;
        Ok(build(&sessions, &actions, window))
    }

    /// 到 `until`（本地日，含）为止的每一场力量训练，旧 → 新，和用到的动作。
    pub(super) fn strength_facts(
        &self,
        until: NaiveDate,
    ) -> Result<(Vec<SessionFact>, StrengthActions)> {
        let mut sets = self.strength_sets_by_workout()?;
        let cache = self.data_dir().and_then(|dir| read_any_catalog_cache(&dir));
        let mut actions = StrengthActions::new();
        let mut statement = self.conn.prepare(&format!(
            "SELECT w.workout_id, date(w.start_time, 'localtime'), w.provider, w.training_load,
                    w.strength_total_sets, w.strength_total_reps, w.strength_rest_seconds,
                    w.strength_groups_json,
                    COALESCE((SELECT o.sets_from_file FROM workout_fit_overrides o
                               WHERE o.workout_id = w.workout_id), 0),
                    EXISTS(SELECT 1 FROM strength_logs l WHERE l.attached_to = w.workout_id)
                      OR EXISTS(SELECT 1 FROM workout_strength_overlays v WHERE v.workout_id = w.workout_id)
               FROM workouts_visible w
              WHERE {IS_STRENGTH} AND date(w.start_time, 'localtime') <= ?1
              ORDER BY w.start_time, w.workout_id"
        ))?;
        let mut rows = statement.query([until.to_string()])?;
        let mut sessions = Vec::new();
        while let Some(row) = rows.next()? {
            let workout_id: String = row.get(0)?;
            let Ok(date) = NaiveDate::parse_from_str(&row.get::<_, String>(1)?, "%Y-%m-%d") else {
                continue;
            };
            // 逐组用修正 .fit 里的那几场，不按云端的汇总对齐（和详情页同一个口径）。
            let from_file: bool = row.get(8)?;
            let local = from_file || row.get(9)?;
            let detail = build_strength_workout_detail(
                sets.remove(&workout_id).unwrap_or_default(),
                true,
                row.get::<_, Option<i32>>(4)?.filter(|_| !from_file),
                row.get::<_, Option<i32>>(5)?.filter(|_| !from_file),
                row.get(6)?,
                row.get::<_, Option<String>>(7)?
                    .as_deref()
                    .filter(|_| !local),
            );
            let mut session = SessionFact {
                workout_id,
                date,
                provider: row.get(2)?,
                training_load: row.get::<_, Option<f64>>(3)?.filter(|load| *load > 0.0),
                total_sets: None,
                sets: Vec::new(),
            };
            if let Some(mut detail) = detail {
                session.total_sets = Some(detail.total_sets).filter(|n| *n > 0);
                enrich_strength_detail(&mut detail, cache.as_ref());
                for set in detail.sets {
                    actions
                        .entry(set.action_code)
                        .or_insert_with(|| describe(&set, cache.as_ref()));
                    session.sets.push(SetFact {
                        action_code: set.action_code,
                        reps: set.reps,
                        weight_kg: set.weight_kg,
                        weight_unit: set.weight_unit,
                    });
                }
            }
            sessions.push(session);
        }
        self.apply_local_actions(&mut actions, cache.as_ref())?;
        Ok((sessions, actions))
    }

    /// 库里有没有力量训练：没有就不必替这个用户拉动作目录。
    pub fn has_strength_workouts(&self) -> Result<bool> {
        Ok(self.conn.query_row(
            &format!("SELECT EXISTS(SELECT 1 FROM workouts_visible w WHERE {IS_STRENGTH})"),
            [],
            |row| row.get(0),
        )?)
    }

    /// 每场的逐组记录。先整批取：几百场逐场查会慢一个数量级。
    fn strength_sets_by_workout(&self) -> Result<HashMap<String, Vec<StrengthSetRow>>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT s.workout_id, s.set_index, s.action_code, s.exercise_key, s.muscle_group,
                    s.reps, s.weight_value, s.weight_unit, s.weight_kg, s.exercise_label
               FROM workout_strength_sets s
               JOIN workouts_visible w ON w.workout_id = s.workout_id
              WHERE {IS_STRENGTH}
              ORDER BY s.workout_id, s.set_index"
        ))?;
        let mut rows = statement.query([])?;
        let mut out: HashMap<String, Vec<StrengthSetRow>> = HashMap::new();
        while let Some(row) = rows.next()? {
            out.entry(row.get(0)?).or_default().push(StrengthSetRow {
                set_index: row.get(1)?,
                action_code: row.get(2)?,
                exercise_key: row.get(3)?,
                muscle_group: row.get(4)?,
                reps: row.get(5)?,
                weight_value: row.get(6)?,
                weight_unit: row.get(7)?,
                weight_kg: row.get(8)?,
                duration_ms: None,
                avg_hr: None,
                calories_kcal: None,
                exercise_name: row.get(9)?,
                secondary_muscle_groups: Vec::new(),
                bodyweight: None,
            });
        }
        Ok(out)
    }

    /// 套上用户的本地名、归并和肌群修正。归并到的动作自己可能一次都没练过，也要认得它。
    fn apply_local_actions(
        &self,
        actions: &mut StrengthActions,
        cache: Option<&StrengthCatalogCache>,
    ) -> Result<()> {
        let locals = self.strength_action_locals()?;
        let targets = locals.iter().filter_map(|local| local.merge_into);
        for code in targets.chain(locals.iter().map(|local| local.action_code)) {
            actions
                .entry(code)
                .or_insert_with(|| describe_code(code, cache));
        }
        for local in locals {
            let Some(info) = actions.get_mut(&local.action_code) else {
                continue;
            };
            info.alias = local.alias;
            info.merge_into = local.merge_into;
            if let Some(group) = local.muscle_group {
                info.secondary_muscle_groups.retain(|item| *item != group);
                info.muscle_corrected = true;
                info.muscle_group = Some(group);
            }
        }
        Ok(())
    }
}

/// 一组的动作是什么（主 / 辅肌群、英文名已由动作目录补过）。
fn describe(set: &StrengthSetRow, cache: Option<&StrengthCatalogCache>) -> ActionInfo {
    ActionInfo {
        exercise_key: set.exercise_key.clone(),
        exercise_name: set.exercise_name.clone(),
        muscle_group: set.muscle_group.clone(),
        secondary_muscle_groups: set.secondary_muscle_groups.clone(),
        self_weight: is_self_weight(set.action_code, catalog_self_weight(set.action_code, cache)),
        ..Default::default()
    }
}

fn describe_code(code: i32, cache: Option<&StrengthCatalogCache>) -> ActionInfo {
    let (key, muscle) = resolve_strength_action(code);
    let entry = cache.and_then(|cache| cache.actions.iter().find(|a| a.action_code == code));
    let muscle = muscle
        .map(str::to_string)
        .or_else(|| entry.and_then(|entry| entry.primary_groups.first().cloned()));
    ActionInfo {
        exercise_key: key.map(str::to_string),
        exercise_name: entry
            .filter(|_| cache.is_some_and(|c| c.lang == STRENGTH_CATALOG_EXPORT_LANG))
            .map(|entry| entry.name.clone()),
        secondary_muscle_groups: entry
            .map(|entry| entry.secondary_groups.clone())
            .unwrap_or_default()
            .into_iter()
            .filter(|group| Some(group) != muscle.as_ref())
            .collect(),
        muscle_group: muscle,
        self_weight: is_self_weight(code, entry.and_then(|entry| entry.self_weight)),
        ..Default::default()
    }
}

fn catalog_self_weight(code: i32, cache: Option<&StrengthCatalogCache>) -> Option<bool> {
    let cache = cache?;
    let at = cache
        .actions
        .binary_search_by_key(&code, |action| action.action_code)
        .ok()?;
    cache.actions[at].self_weight
}

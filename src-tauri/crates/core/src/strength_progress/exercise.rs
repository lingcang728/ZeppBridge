//! 单动作：每一场的曲线点和个人纪录。

use super::*;
use std::collections::BTreeSet;

/// 估算 1RM（Epley）。次数不在 1–[`ONE_REP_MAX_REPS`] 之间、没有重量就不估；1 次就是那个重量本身。
pub fn estimate_one_rep_max(weight_kg: f64, reps: i32) -> Option<f64> {
    if !weight_kg.is_finite() || weight_kg <= 0.0 || !(1..=ONE_REP_MAX_REPS).contains(&reps) {
        return None;
    }
    Some(round2(if reps == 1 {
        weight_kg
    } else {
        weight_kg * (1.0 + f64::from(reps) / 30.0)
    }))
}

/// 「同一个重量」按 0.01 kg 归：磅换算成千克带一串小数，直接比浮点数对不上。
pub fn weight_key(kg: f64) -> i64 {
    (kg * 100.0).round() as i64
}

fn key_kg(key: i64) -> f64 {
    key as f64 / 100.0
}

/// 比现有的大才换；并列留最早的。返回有没有刷新（第一笔不算刷新）。
fn beat(slot: &mut Option<StrengthRecord>, candidate: Option<StrengthRecord>) -> bool {
    let Some(candidate) = candidate else {
        return false;
    };
    let better = slot
        .as_ref()
        .is_some_and(|best| candidate.value > best.value);
    if better || slot.is_none() {
        *slot = Some(candidate);
    }
    better
}

/// 一场里的一组最好成绩：值、重量、次数。
type Best = Option<(f64, f64, i32)>;

fn keep(best: &mut Best, value: f64, kg: f64, reps: i32) {
    if best.is_none_or(|(old, ..)| value > old) {
        *best = Some((value, kg, reps));
    }
}

/// 一场里这个动作的汇总。
#[derive(Default)]
struct Totals {
    reps_at: BTreeMap<i64, i32>,
    set_volume: Best,
    one_rep: Best,
    volume: Option<f64>,
    without_weight: i64,
    unit: Option<String>,
}

fn totals(sets: &[&SetFact], self_weight: bool) -> Totals {
    let mut out = Totals::default();
    for set in sets {
        let Some(kg) = set.weight() else {
            out.without_weight += 1;
            continue;
        };
        out.unit = Some(set.weight_unit.clone());
        let Some(volume) = set.volume() else { continue };
        let slot = out.reps_at.entry(weight_key(kg)).or_default();
        *slot = (*slot).max(set.reps);
        out.volume = Some(out.volume.unwrap_or(0.0) + volume);
        keep(&mut out.set_volume, volume, kg, set.reps);
        if let Some(estimate) = estimate_one_rep_max(kg, set.reps).filter(|_| !self_weight) {
            keep(&mut out.one_rep, estimate, kg, set.reps);
        }
    }
    out
}

#[derive(Default)]
struct Tally {
    codes: BTreeSet<i32>,
    sessions: Vec<ExerciseSession>,
    weight_unit: Option<String>,
    records: ExerciseRecords,
    reps_at_weight: BTreeMap<i64, StrengthRecord>,
    ever_weighted: bool,
    max_reps: Option<StrengthRecord>,
}

impl Tally {
    /// 时间窗之前的场次也要过一遍（`shown = false`）：纪录和它们比，曲线不画它们。
    fn add(&mut self, session: &SessionFact, sets: &[&SetFact], self_weight: bool, shown: bool) {
        let totals = totals(sets, self_weight);
        let max_reps = sets.iter().map(|set| set.reps.max(0)).max().unwrap_or(0);
        let top = totals
            .reps_at
            .last_key_value()
            .map(|(key, reps)| (key_kg(*key), *reps));
        self.ever_weighted |= top.is_some();
        if totals.unit.is_some() {
            self.weight_unit = totals.unit.clone();
        }
        let new_records = self.compare(session, &totals, top, max_reps);
        if !shown {
            return;
        }
        self.sessions.push(ExerciseSession {
            workout_id: session.workout_id.clone(),
            date: session.date.to_string(),
            sets: sets.len() as i64,
            reps: sets.iter().map(|set| i64::from(set.reps.max(0))).sum(),
            top_weight_kg: top.map(|(kg, _)| kg),
            top_weight_reps: top.map(|(_, reps)| reps),
            best_set_volume_kg: totals.set_volume.map(|(v, ..)| round2(v)),
            volume_kg: totals.volume.map(round2),
            sets_without_weight: totals.without_weight,
            estimated_one_rep_max_kg: totals.one_rep.map(|(v, ..)| v),
            max_reps,
            reps_at: totals
                .reps_at
                .iter()
                .rev()
                .map(|(key, reps)| RepsAt {
                    weight_kg: key_kg(*key),
                    reps: *reps,
                })
                .collect(),
            new_records,
        });
    }

    /// 和之前的全部历史比，刷新了哪些纪录。
    fn compare(
        &mut self,
        session: &SessionFact,
        totals: &Totals,
        top: Option<(f64, i32)>,
        max_reps: i32,
    ) -> Vec<RecordKind> {
        let record = |value: f64, kg: Option<f64>, reps: Option<i32>| StrengthRecord {
            value: round2(value),
            workout_id: session.workout_id.clone(),
            date: session.date.to_string(),
            weight_kg: kg.map(round2),
            reps,
        };
        let of_set = |best: Best| best.map(|(v, kg, reps)| record(v, Some(kg), Some(reps)));
        let records = &mut self.records;
        let mut more_reps = false;
        for (key, reps) in &totals.reps_at {
            let candidate = record(f64::from(*reps), Some(key_kg(*key)), Some(*reps));
            match self.reps_at_weight.get_mut(key) {
                Some(best) if candidate.value > best.value => {
                    *best = candidate;
                    more_reps = true;
                }
                Some(_) => {}
                // 头一回用这个重量，没有可比的，不算刷新。
                None => {
                    self.reps_at_weight.insert(*key, candidate);
                }
            }
        }
        let most = (max_reps > 0).then(|| record(f64::from(max_reps), None, Some(max_reps)));
        let reps_hit = beat(&mut self.max_reps, most);
        let hits = [
            (
                beat(
                    &mut records.max_weight,
                    top.map(|(kg, reps)| record(kg, Some(kg), Some(reps))),
                ),
                RecordKind::MaxWeight,
            ),
            (
                beat(&mut records.best_set_volume, of_set(totals.set_volume)),
                RecordKind::SetVolume,
            ),
            (
                beat(
                    &mut records.best_session_volume,
                    totals.volume.map(|v| record(v, None, None)),
                ),
                RecordKind::SessionVolume,
            ),
            (
                beat(&mut records.best_one_rep_max, of_set(totals.one_rep)),
                RecordKind::OneRepMax,
            ),
            (more_reps, RecordKind::RepsAtWeight),
            // 录重量的动作，轻重量多做几下不是进步：只有从没录过重量的动作才看「最多次数」。
            (reps_hit && !self.ever_weighted, RecordKind::MaxReps),
        ];
        hits.into_iter()
            .filter_map(|(hit, kind)| hit.then_some(kind))
            .collect()
    }

    fn finish(mut self, code: i32, info: &ActionInfo) -> Option<ExerciseProgress> {
        if self.sessions.is_empty() {
            return None;
        }
        let mut seen: BTreeMap<i64, usize> = BTreeMap::new();
        for entry in self.sessions.iter().flat_map(|session| &session.reps_at) {
            *seen.entry(weight_key(entry.weight_kg)).or_default() += 1;
        }
        // 出现场次多的在前；一样多的，重的在前。
        let mut common: Vec<(i64, usize)> = seen.into_iter().collect();
        common.sort_by(|a, b| b.1.cmp(&a.1).then(b.0.cmp(&a.0)));
        self.records.reps_at_weight = self.reps_at_weight.into_values().rev().collect();
        self.records.max_reps = self.max_reps.filter(|_| !self.ever_weighted);
        Some(ExerciseProgress {
            action_code: code,
            source_codes: self.codes.into_iter().collect(),
            exercise_key: info.exercise_key.clone(),
            exercise_name: info.exercise_name.clone(),
            alias: info.alias.clone(),
            muscle_group: info.muscle_group.clone(),
            secondary_muscle_groups: info.secondary_muscle_groups.clone(),
            muscle_corrected: info.muscle_corrected,
            self_weight: info.self_weight,
            weight_unit: self.weight_unit,
            sessions: self.sessions,
            common_weights_kg: common
                .into_iter()
                .take(COMMON_WEIGHTS)
                .map(|(key, _)| key_kg(key))
                .collect(),
            records: self.records,
        })
    }
}

pub(super) fn exercises(
    sessions: &[SessionFact],
    actions: &BTreeMap<i32, ActionInfo>,
    window: Window,
) -> Vec<ExerciseProgress> {
    let mut tallies: BTreeMap<i32, Tally> = BTreeMap::new();
    for session in sessions.iter().filter(|s| s.date <= window.end) {
        let mut by_action: BTreeMap<i32, Vec<&SetFact>> = BTreeMap::new();
        for set in &session.sets {
            if set.action_code != UNASSIGNED_ACTION {
                let code = canonical(set.action_code, actions);
                by_action.entry(code).or_default().push(set);
            }
        }
        for (code, sets) in by_action {
            let tally = tallies.entry(code).or_default();
            tally.codes.extend(sets.iter().map(|set| set.action_code));
            let self_weight = actions.get(&code).is_some_and(|info| info.self_weight);
            tally.add(session, &sets, self_weight, window.contains(session.date));
        }
    }
    let blank = ActionInfo::default();
    let mut out: Vec<ExerciseProgress> = tallies
        .into_iter()
        .filter_map(|(code, tally)| tally.finish(code, actions.get(&code).unwrap_or(&blank)))
        .collect();
    let last = |e: &ExerciseProgress| e.sessions.last().map(|s| s.date.clone());
    out.sort_by(|a, b| {
        (b.sessions.len().cmp(&a.sessions.len()))
            .then(last(b).cmp(&last(a)))
            .then(a.action_code.cmp(&b.action_code))
    });
    out
}

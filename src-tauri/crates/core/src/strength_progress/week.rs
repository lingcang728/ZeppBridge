//! 每周各肌群的组数与容量；生理负荷单独一列。

use super::*;
use chrono::Datelike;

fn week_start(date: NaiveDate) -> NaiveDate {
    let back = u64::from(date.weekday().num_days_from_monday());
    date.checked_sub_days(Days::new(back)).unwrap_or(date)
}

fn plus(date: NaiveDate, days: u64) -> NaiveDate {
    date.checked_add_days(Days::new(days)).unwrap_or(date)
}

pub(super) fn weeks(
    sessions: &[SessionFact],
    actions: &BTreeMap<i32, ActionInfo>,
    window: Window,
) -> Vec<StrengthWeek> {
    let mut by_week: BTreeMap<NaiveDate, Vec<&SessionFact>> = BTreeMap::new();
    for session in sessions.iter().filter(|s| window.contains(s.date)) {
        by_week
            .entry(week_start(session.date))
            .or_default()
            .push(session);
    }
    let (Some(first), Some(last)) = (
        by_week.keys().next().copied(),
        by_week.keys().next_back().copied(),
    ) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut start = first;
    while start <= last {
        let end = plus(start, 6);
        let week = by_week.remove(&start).unwrap_or_default();
        let loads: Vec<f64> = week.iter().filter_map(|s| s.training_load).collect();
        out.push(StrengthWeek {
            week_start: start.to_string(),
            week_end: end.to_string(),
            partial: window.start.is_some_and(|from| from > start) || window.end < end,
            sessions: week.len() as i64,
            sessions_without_sets: week.iter().filter(|s| s.sets.is_empty()).count() as i64,
            muscles: muscles(week.iter().flat_map(|s| s.sets.iter()), actions),
            training_load: (!loads.is_empty()).then(|| round2(loads.iter().sum())),
            training_load_sessions: loads.len() as i64,
        });
        start = plus(start, 7);
    }
    out
}

fn row<'m>(rows: &'m mut BTreeMap<String, MuscleWeek>, group: &str) -> &'m mut MuscleWeek {
    rows.entry(group.to_string()).or_insert_with(|| MuscleWeek {
        muscle_group: group.to_string(),
        sets: 0,
        volume_kg: None,
        sets_without_weight: 0,
        secondary_sets: 0,
    })
}

fn muscles<'a>(
    sets: impl Iterator<Item = &'a SetFact>,
    actions: &BTreeMap<i32, ActionInfo>,
) -> Vec<MuscleWeek> {
    let mut rows: BTreeMap<String, MuscleWeek> = BTreeMap::new();
    for set in sets {
        let (primary, secondary) = muscles_of(set.action_code, actions);
        if let Some(group) = primary {
            let row = row(&mut rows, group);
            row.sets += 1;
            row.sets_without_weight += i64::from(set.weight().is_none());
            if let Some(volume) = set.volume() {
                row.volume_kg = Some(row.volume_kg.unwrap_or(0.0) + volume);
            }
        }
        for group in secondary.iter().filter(|group| primary != Some(group)) {
            row(&mut rows, group).secondary_sets += 1;
        }
    }
    let mut out: Vec<MuscleWeek> = rows
        .into_values()
        .map(|mut row| {
            row.volume_kg = row.volume_kg.map(round2);
            row
        })
        .collect();
    out.sort_by(|a, b| {
        (b.sets.cmp(&a.sets))
            .then(b.secondary_sets.cmp(&a.secondary_sets))
            .then(a.muscle_group.cmp(&b.muscle_group))
    });
    out
}

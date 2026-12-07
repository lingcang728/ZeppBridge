use super::*;

fn day(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
}

fn set(action_code: i32, kg: Option<f64>, reps: i32) -> SetFact {
    SetFact {
        action_code,
        reps,
        weight_kg: kg,
        weight_unit: "kg".into(),
    }
}

fn session(date: &str, sets: Vec<SetFact>) -> SessionFact {
    SessionFact {
        workout_id: format!("w-{date}"),
        date: day(date),
        provider: "legacy".into(),
        training_load: None,
        total_sets: None,
        sets,
    }
}

fn action(muscle: &str, secondary: &[&str]) -> ActionInfo {
    ActionInfo {
        muscle_group: Some(muscle.into()),
        secondary_muscle_groups: secondary.iter().map(|s| s.to_string()).collect(),
        ..Default::default()
    }
}

fn actions() -> BTreeMap<i32, ActionInfo> {
    BTreeMap::from([
        (20, action("chest", &["triceps"])),
        (30, action("back", &["biceps"])),
    ])
}

fn all(sessions: &[SessionFact]) -> StrengthProgress {
    build(sessions, &actions(), Window::last(None, day("2026-06-30")))
}

fn last_four_weeks(sessions: &[SessionFact]) -> StrengthProgress {
    build(
        sessions,
        &actions(),
        Window::last(Some(28), day("2026-06-30")),
    )
}

#[test]
fn one_rep_max_is_epley_and_only_up_to_ten_reps() {
    assert_eq!(estimate_one_rep_max(90.0, 10), Some(120.0));
    assert_eq!(estimate_one_rep_max(100.0, 1), Some(100.0));
    assert_eq!(estimate_one_rep_max(100.0, 11), None);
    assert_eq!(estimate_one_rep_max(100.0, 0), None);
    assert_eq!(estimate_one_rep_max(0.0, 5), None);
    // 自重动作录的是附加重量，不是举起的总重量，不估。
    let mut table = actions();
    table.get_mut(&20).unwrap().self_weight = true;
    let sessions = [session("2026-06-01", vec![set(20, Some(10.0), 5)])];
    let progress = build(&sessions, &table, Window::last(None, day("2026-06-30")));
    let exercise = &progress.exercises[0];
    assert_eq!(exercise.sessions[0].estimated_one_rep_max_kg, None);
    assert!(exercise.records.best_one_rep_max.is_none());
    assert!(exercise.records.max_weight.is_some());
}

#[test]
fn records_keep_their_own_rules() {
    let sessions = [
        session(
            "2026-06-01",
            vec![set(20, Some(60.0), 8), set(20, Some(60.0), 6)],
        ),
        session(
            "2026-06-08",
            vec![
                set(20, Some(70.0), 3),
                set(20, Some(40.0), 15),
                set(20, Some(60.0), 9),
            ],
        ),
        // 追平不算刷新，纪录留在最早做到的那一场。
        session("2026-06-15", vec![set(20, Some(70.0), 3)]),
    ];
    let progress = all(&sessions);
    let exercise = &progress.exercises[0];
    let records = &exercise.records;
    let max = records.max_weight.as_ref().unwrap();
    assert_eq!(
        (max.value, max.date.as_str(), max.reps),
        (70.0, "2026-06-08", Some(3))
    );
    // 单组容量：40×15 = 600 > 60×9 = 540。
    let set_volume = records.best_set_volume.as_ref().unwrap();
    assert_eq!((set_volume.value, set_volume.reps), (600.0, Some(15)));
    // 单场总容量：210 + 600 + 540。
    assert_eq!(records.best_session_volume.as_ref().unwrap().value, 1350.0);
    // 估算 1RM：60×(1+9/30) = 78；15 次那组不参与。
    let one_rep = records.best_one_rep_max.as_ref().unwrap();
    assert_eq!((one_rep.value, one_rep.reps), (78.0, Some(9)));
    // 每个重量各自的最多次数，重的在前。
    let at: Vec<_> = records
        .reps_at_weight
        .iter()
        .map(|r| (r.weight_kg.unwrap(), r.value))
        .collect();
    assert_eq!(at, [(70.0, 3.0), (60.0, 9.0), (40.0, 15.0)]);
    assert!(records.max_reps.is_none(), "录过重量的动作不看最多次数");
    assert!(
        exercise.sessions[0].new_records.is_empty(),
        "第一场没有可比的"
    );
    assert_eq!(
        exercise.sessions[1].new_records,
        [
            RecordKind::MaxWeight,
            RecordKind::SetVolume,
            RecordKind::SessionVolume,
            RecordKind::OneRepMax,
            RecordKind::RepsAtWeight
        ]
    );
    assert!(exercise.sessions[2].new_records.is_empty());
}

#[test]
fn records_look_behind_the_window_but_the_curve_does_not() {
    let progress = last_four_weeks(&[
        session("2026-01-05", vec![set(20, Some(100.0), 5)]),
        session("2026-06-20", vec![set(20, Some(80.0), 5)]),
        // 时间窗之后的不算（比如查一段过去的时间）。
        session("2026-07-20", vec![set(20, Some(130.0), 5)]),
    ]);
    let exercise = &progress.exercises[0];
    assert_eq!(progress.start_date.as_deref(), Some("2026-06-03"));
    assert_eq!(exercise.sessions.len(), 1);
    assert!(exercise.sessions[0].new_records.is_empty());
    assert_eq!(exercise.records.max_weight.as_ref().unwrap().value, 100.0);
    assert_eq!(progress.coverage.sessions, 1);
}

#[test]
fn a_bodyweight_exercise_tracks_reps_and_never_invents_a_volume() {
    let progress = all(&[
        session("2026-06-01", vec![set(30, None, 8), set(30, None, 6)]),
        session("2026-06-08", vec![set(30, None, 10)]),
    ]);
    let exercise = &progress.exercises[0];
    assert_eq!(exercise.sessions[0].volume_kg, None);
    assert_eq!(exercise.sessions[0].sets_without_weight, 2);
    assert_eq!(exercise.records.max_reps.as_ref().unwrap().value, 10.0);
    assert_eq!(exercise.sessions[1].new_records, [RecordKind::MaxReps]);
    assert!(exercise.weight_unit.is_none());
    let muscle = &progress.weeks[0].muscles[0];
    assert_eq!((muscle.sets, muscle.volume_kg), (2, None));
}

#[test]
fn sessions_without_sets_are_named_and_never_counted_as_zero() {
    let mut blank = session("2026-06-10", Vec::new());
    blank.total_sets = Some(12);
    blank.training_load = Some(30.0);
    let progress = all(&[
        session("2026-06-08", vec![set(20, Some(60.0), 8), set(0, None, 5)]),
        blank,
    ]);
    let coverage = &progress.coverage;
    assert_eq!((coverage.sessions, coverage.sessions_with_sets), (2, 1));
    assert_eq!(coverage.missing.len(), 1);
    assert_eq!(coverage.missing[0].total_sets, Some(12));
    assert_eq!(coverage.sets_without_action, 1);
    assert_eq!(coverage.sets_without_muscle, 1);
    assert_eq!(progress.exercises.len(), 1, "没选动作的组不成一个动作");
    assert_eq!(progress.exercises[0].sessions.len(), 1);
    let week = &progress.weeks[0];
    assert_eq!((week.sessions, week.sessions_without_sets), (2, 1));
    // 生理负荷单独一列，不掺进组数和容量。
    assert_eq!(
        (week.training_load, week.training_load_sessions),
        (Some(30.0), 1)
    );
    assert_eq!(week.muscles[0].sets, 1);
}

#[test]
fn weeks_count_the_primary_muscle_and_keep_secondary_apart() {
    let progress = all(&[
        session(
            "2026-06-01",
            vec![set(20, Some(50.0), 10), set(30, Some(40.0), 10)],
        ),
        session("2026-06-16", vec![set(20, Some(50.0), 10)]),
    ]);
    let starts: Vec<_> = progress.weeks.iter().map(|w| &w.week_start).collect();
    assert_eq!(starts, ["2026-06-01", "2026-06-08", "2026-06-15"]);
    assert!(progress.weeks[1].muscles.is_empty(), "没练的周是空的");
    let of = |group: &str| {
        let muscles = &progress.weeks[0].muscles;
        let row = muscles.iter().find(|m| m.muscle_group == group).unwrap();
        (row.sets, row.volume_kg, row.secondary_sets)
    };
    assert_eq!(of("triceps"), (0, None, 1));
    assert_eq!(of("chest"), (1, Some(500.0), 0));
}

#[test]
fn a_partly_covered_week_says_so() {
    let progress = last_four_weeks(&[
        session("2026-06-03", vec![set(20, Some(50.0), 10)]),
        session("2026-06-30", vec![set(20, Some(50.0), 10)]),
    ]);
    let partial: Vec<bool> = progress.weeks.iter().map(|w| w.partial).collect();
    assert_eq!(partial, [true, false, false, false, true]);
}

#[test]
fn merging_changes_the_view_and_keeps_the_original_codes() {
    let mut table = actions();
    table.insert(
        2999,
        ActionInfo {
            merge_into: Some(20),
            ..Default::default()
        },
    );
    let sessions = [
        session("2026-06-01", vec![set(20, Some(50.0), 10)]),
        session("2026-06-08", vec![set(2999, Some(55.0), 10)]),
    ];
    let progress = build(&sessions, &table, Window::last(None, day("2026-06-30")));
    assert_eq!(progress.exercises.len(), 1);
    assert_eq!(progress.exercises[0].action_code, 20);
    assert_eq!(progress.exercises[0].source_codes, [20, 2999]);
    assert_eq!(progress.weeks[1].muscles[0].muscle_group, "chest");
}

#[test]
fn the_same_weight_in_pounds_is_one_weight() {
    let pounds = 45.0 * crate::decoder::strength::LB_TO_KG;
    let progress = all(&[
        session("2026-06-01", vec![set(20, Some(pounds), 8)]),
        session("2026-06-08", vec![set(20, Some(pounds + 1e-9), 10)]),
    ]);
    assert_eq!(progress.exercises[0].records.reps_at_weight.len(), 1);
    assert_eq!(progress.exercises[0].common_weights_kg, [20.41]);
}

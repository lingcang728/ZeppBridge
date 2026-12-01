//! 分析型工具：full 模式能调、每项指标四样齐全、task 范围一律拒绝、用户排除的指标拿不到。

use super::*;

const TOOLS: [&str; 4] = ANALYSIS_TOOLS;

fn ok(result: &Value) -> &Value {
    assert_eq!(result["isError"], false, "{}", result["content"][0]["text"]);
    &result["structuredContent"]
}

fn assert_four_facts(metric: &Value) {
    assert!(metric["unit"].is_string(), "{metric}");
    for side in metric
        .get("a")
        .filter(|side| side.is_object())
        .into_iter()
        .chain(metric.get("b").filter(|side| side.is_object()))
        .chain(metric.get("source").map(|_| metric))
    {
        assert!(side["source"]["table"].is_string(), "{metric}");
        assert!(side["source"]["channels"].is_object(), "{metric}");
        assert!(side["window"]["endDate"].is_string(), "{metric}");
        for key in ["have", "total"] {
            assert!(side["coverage"][key].is_i64(), "{metric}");
        }
        assert!(side["coverage"]["unit"].is_string(), "{metric}");
    }
}

fn library() -> TestLibrary {
    let library = TestLibrary::empty();
    let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
    for (id, days_ago) in [("w1", 3), ("w2", 10), ("w3", 40)] {
        db.insert_workout(&run_workout(id, utc_noon(days_ago), 140))
            .unwrap();
    }
    let mut lift = run_workout("lift", utc_noon(5), 110);
    lift.workout_type = "strength".into();
    lift.normalized_type = "strength".into();
    lift.effective_type = "strength".into();
    lift.zepp_type = Some(52);
    lift.distance_meters = None;
    db.insert_workout(&lift).unwrap();
    drop(db);
    let conn = rusqlite::Connection::open(library.0.join("zepp.db")).unwrap();
    conn.execute(
        "INSERT INTO workout_strength_sets(workout_id, set_index, action_code, exercise_key,
            muscle_group, reps, weight_value, weight_unit, weight_kg)
         VALUES('lift', 1, 21, NULL, 'chest', 8, 50, 'kg', 50)",
        [],
    )
    .unwrap();
    library
}

#[test]
fn every_analysis_metric_says_source_unit_window_and_coverage() {
    let library = library();
    for tool in TOOLS {
        let result = library.call(&AccessScope::FullReadOnly, tool, json!({}));
        let payload = ok(&result);
        let metrics = payload["metrics"].as_array().unwrap();
        if tool != "get_route_comparison" {
            assert!(!metrics.is_empty(), "{tool}");
        }
        for metric in metrics {
            assert_four_facts(metric);
        }
        assert_no_pathish_keys(payload, tool);
    }
    let strength = library.call(
        &AccessScope::FullReadOnly,
        "get_strength_progress",
        json!({"actionCode": 21}),
    );
    let exercise = &ok(&strength)["exercises"][0];
    assert_eq!(exercise["sourceCodes"], json!([21]));
    assert_eq!(exercise["sessions"][0]["topWeightKg"], 50.0);
}

#[test]
fn analysis_tools_are_refused_in_task_scope_even_with_an_open_task() {
    let library = library();
    library.share_task(
        "t1",
        &task_payload("t1", &["w1"], &["workout", "recovery"]),
        true,
    );
    for tool in TOOLS {
        let result = library.call(&AccessScope::TaskScoped, tool, json!({}));
        assert_eq!(result["isError"], true, "{tool}");
        assert_eq!(
            result["structuredContent"]["error"]["code"],
            json!(access::SCOPE_DENIED),
            "{tool}"
        );
        assert!(
            !result.to_string().contains("\"w2\""),
            "{tool} 漏出了授权外的运动"
        );
    }
}

#[test]
fn excluded_metrics_leave_the_analysis_too() {
    let library = library();
    {
        let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
        db.set_metric_excluded("training_load", true).unwrap();
    }
    for tool in ["get_period_comparison", "get_strength_progress"] {
        let result = library.call(&AccessScope::FullReadOnly, tool, json!({}));
        let payload = ok(&result);
        assert!(payload["metrics"]
            .as_array()
            .unwrap()
            .iter()
            .all(|metric| metric["metric"] != "training_load"));
        assert!(payload["excludedByUser"].is_object(), "{tool}");
    }
}

#[test]
fn bad_arguments_are_explained_instead_of_guessed() {
    let library = library();
    for (tool, args) in [
        ("get_strength_progress", json!({"muscleGroup": "wings"})),
        ("get_strength_progress", json!({"actionCode": "bench"})),
        ("get_period_comparison", json!({"startDate": "2026-01-01"})),
        (
            "get_period_comparison",
            json!({"startDate": "2026-02-01", "endDate": "2026-01-01"}),
        ),
        (
            "get_period_comparison",
            json!({"compareStartDate": "2026-01-01", "compareEndDate": "2026-01-02"}),
        ),
        (
            "get_period_comparison",
            json!({"startDate": "2026-01-01", "endDate": "2026-01-10",
                   "compareStartDate": "2026-01-05", "compareEndDate": "2026-01-06"}),
        ),
    ] {
        let result = library.call(&AccessScope::FullReadOnly, tool, args.clone());
        assert_eq!(result["isError"], true, "{tool} {args}");
    }
}

//! prompts：两条协议路径都在；数据按规则挑好；task 范围只露它本来能看的。

use super::*;
use crate::prompts::{prompt_get, prompt_list};

fn get(library: &TestLibrary, scope: &AccessScope, name: &str, arguments: Value) -> Value {
    try_get(library, scope, name, arguments).unwrap_or_else(|error| panic!("{}", error.message))
}

fn try_get(
    library: &TestLibrary,
    scope: &AccessScope,
    name: &str,
    arguments: Value,
) -> Result<Value, RpcError> {
    prompt_get(
        &json!({ "name": name, "arguments": arguments }),
        scope,
        &|| {
            let db = Database::open_read_only(library.0.join("zepp.db"))
                .map_err(|error| (ERR_DATABASE, error.user_message()))?;
            Ok((db, 0))
        },
    )
}

fn names(list: &Value) -> Vec<&str> {
    list["prompts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|prompt| prompt["name"].as_str().unwrap())
        .collect()
}

/// 所有消息拼成一段。
fn text(result: &Value) -> String {
    result["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|message| {
            assert_eq!(message["role"], "user");
            assert_eq!(message["content"]["type"], "text");
            message["content"]["text"].as_str().unwrap()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn library() -> TestLibrary {
    let library = TestLibrary::empty();
    let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
    for (id, days_ago) in [
        ("run-new", 2),
        ("run-b", 9),
        ("run-c", 16),
        ("run-ancient", 400),
    ] {
        db.insert_workout(&run_workout(id, utc_noon(days_ago), 140))
            .unwrap();
    }
    let mut ride = run_workout("ride", utc_noon(1), 120);
    ride.workout_type = "cycling".into();
    ride.normalized_type = "cycling".into();
    ride.effective_type = "cycling".into();
    ride.zepp_type = Some(9);
    db.insert_workout(&ride).unwrap();
    let mut blip = run_workout("blip", utc_noon(0) - Duration::hours(1), 100);
    blip.end_time = blip.start_time + Duration::minutes(4);
    db.insert_workout(&blip).unwrap();
    library
}

/// 旧协议和新协议都声明并应答 prompts；新协议带信封。
#[test]
fn prompts_are_declared_and_answered_on_both_protocol_paths() {
    let legacy = handle("initialize", &json!({})).unwrap();
    assert_eq!(legacy["capabilities"]["prompts"], json!({}));
    let meta = json!({ "io.modelcontextprotocol/protocolVersion": "2026-07-28" });
    let modern = handle("server/discover", &json!({ "_meta": meta })).unwrap();
    assert_eq!(modern["capabilities"]["prompts"], json!({}));

    let legacy = handle("prompts/list", &json!({})).unwrap();
    let modern = handle("prompts/list", &json!({ "_meta": meta })).unwrap();
    assert_eq!(legacy["prompts"], modern["prompts"]);
    assert!(legacy.get("resultType").is_none() && legacy.get("ttlMs").is_none());
    assert_eq!(modern["resultType"], json!("complete"));
    assert!(modern["ttlMs"].as_i64().unwrap() > 0);

    for params in [
        json!({ "name": "nope" }),
        json!({ "name": "nope", "_meta": meta }),
        json!({}),
    ] {
        let error = handle("prompts/get", &params).unwrap_err();
        assert_eq!(error.code, ERR_INVALID_PARAMS);
    }
}

#[test]
fn every_prompt_is_listed_with_string_arguments_and_answers() {
    let library = library();
    let list = prompt_list(&AccessScope::FullReadOnly);
    let names = names(&list);
    assert_eq!(names.len(), 10);
    for prompt in list["prompts"].as_array().unwrap() {
        assert!(prompt["title"].is_string() && prompt["description"].is_string());
        for argument in prompt["arguments"].as_array().unwrap() {
            assert!(argument["name"].is_string() && argument["required"] == false);
        }
    }
    for name in names {
        if name == "race_review" {
            continue;
        }
        let result = get(&library, &AccessScope::FullReadOnly, name, json!({}));
        let text = text(&result);
        assert!(result["messages"].as_array().unwrap().len() > 1, "{name}");
        assert!(text.contains("do not guess"), "{name}");
        assert_no_pathish_keys(&result, name);
    }
    // 没有比赛记录：说清楚要什么，不拿别的运动顶替。
    let error = try_get(
        &library,
        &AccessScope::FullReadOnly,
        "race_review",
        json!({}),
    )
    .unwrap_err();
    assert!(error.message.contains("workoutId or date"));
    let race = get(
        &library,
        &AccessScope::FullReadOnly,
        "race_review",
        json!({ "workoutId": "run-new" }),
    );
    let race = text(&race);
    assert!(race.contains("\"run-b\"") && race.contains("get_period_comparison"));
    assert!(!race.contains("\"run-ancient\""));
}

#[test]
fn the_workout_review_picks_what_the_cards_would_pick() {
    let library = library();
    let full = AccessScope::FullReadOnly;
    // 最近一次够长的是骑车；四分钟的自动识别活动不算。
    let latest = text(&get(&library, &full, "review_workout", json!({})));
    assert!(latest.contains("Review this workout (cycling"));
    let run = get(&library, &full, "review_workout", json!({ "sport": "run" }));
    let selected = run["messages"][1]["content"]["text"].as_str().unwrap();
    for id in ["run-new", "run-b", "run-c"] {
        assert!(selected.contains(id), "{id}");
    }
    for id in ["run-ancient", "ride", "blip"] {
        assert!(!selected.contains(&format!("\"{id}\"")), "{id}");
    }
    let date = (Local::now().date_naive() - Duration::days(9)).to_string();
    let dated = text(&get(
        &library,
        &full,
        "review_workout",
        json!({ "date": date }),
    ));
    assert!(dated.contains("get_workout_insight {\"workoutId\":\"run-b\"}"));

    for (name, arguments) in [
        ("review_workout", json!({ "workoutId": "nope" })),
        ("review_workout", json!({ "date": "yesterday" })),
        ("review_workout", json!({ "days": "7" })),
        ("review_workout", json!({ "sport": 3 })),
        ("strength_progress", json!({ "actionCode": "bench" })),
        ("strength_progress", json!({ "muscleGroup": "wings" })),
        ("compare_periods", json!({ "startDate": "2026-01-01" })),
        ("week_review", json!({ "date": "2999-01-01" })),
    ] {
        let error = try_get(&library, &full, name, arguments.clone()).unwrap_err();
        assert_eq!(error.code, ERR_INVALID_PARAMS, "{name} {arguments}");
    }
}

#[test]
fn task_scope_prompts_show_nothing_the_tools_would_refuse() {
    let library = library();
    let scope = AccessScope::TaskScoped;
    let list = prompt_list(&scope);
    assert_eq!(names(&list), ["review_workout", "recent_sessions"]);

    // 没有开放的任务：什么都拿不到，也不透露有没有运动。
    let error = try_get(&library, &scope, "review_workout", json!({})).unwrap_err();
    assert!(
        error.message.contains(access::SCOPE_NO_GRANTS),
        "{}",
        error.message
    );

    library.share_task("t1", &task_payload("t1", &["run-b"], &["workout"]), true);
    for (name, arguments) in [
        ("review_workout", json!({})),
        ("review_workout", json!({ "workoutId": "run-b" })),
        ("recent_sessions", json!({ "sport": "run" })),
    ] {
        let text = text(&get(&library, &scope, name, arguments));
        assert!(text.contains("run-b"), "{name}");
        for id in ["run-new", "run-c", "run-ancient", "\"ride\""] {
            assert!(!text.contains(id), "{name} 漏出了 {id}");
        }
        assert!(!text.contains("watch-serial-001"));
        assert!(
            !text.contains("get_training_context {"),
            "{name} 放进了整库视角"
        );
        assert!(text.contains("only sees the tasks I shared"));
    }
    // 授权外的运动当作不存在，其余命令一律拒绝，不开库。
    assert!(try_get(
        &library,
        &scope,
        "review_workout",
        json!({ "workoutId": "run-new" })
    )
    .is_err());
    let hidden: Vec<String> = names(&prompt_list(&AccessScope::FullReadOnly))
        .into_iter()
        .filter(|name| !names(&list).contains(name))
        .map(str::to_string)
        .collect();
    for name in hidden {
        let error = prompt_get(&json!({ "name": name }), &scope, &|| {
            panic!("{name} 不该打开库")
        })
        .unwrap_err();
        assert!(error.message.contains(access::SCOPE_DENIED));
    }
}

#[test]
fn prompts_respect_metrics_the_user_took_out() {
    let library = library();
    {
        let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
        db.set_metric_excluded("training_load", true).unwrap();
    }
    let text = text(&get(
        &library,
        &AccessScope::FullReadOnly,
        "compare_periods",
        json!({}),
    ));
    assert!(text.contains("excludedByUser"));
    assert!(!text.contains("\"metric\":\"training_load\""));
}

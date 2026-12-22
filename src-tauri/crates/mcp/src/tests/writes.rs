use super::*;

fn ok(result: &Value) -> &Value {
    assert_eq!(result["isError"], false, "{result}");
    &result["structuredContent"]
}

#[test]
fn task_scope_refuses_every_write_and_action_and_writes_nothing() {
    let library = TestLibrary::empty();
    library.share_task("t1", &task_payload("t1", &[], &["sleep"]), true);
    for (name, args) in [
        (
            "save_injury",
            json!({ "title": "左膝", "startDate": "2026-10-01" }),
        ),
        (
            "save_life_event",
            json!({ "title": "出差", "category": "travel", "startDate": "2026-10-01" }),
        ),
        (
            "save_race",
            json!({ "name": "城市马拉松", "raceDate": "2026-12-01", "sport": "running" }),
        ),
        (
            "save_shoe",
            json!({ "name": "跑鞋", "sport": "running", "startedOn": "2026-10-01" }),
        ),
        ("annotate_workout", json!({ "workoutId": "w1", "rpe": 5 })),
        (
            "set_workout_type",
            json!({ "workoutId": "w1", "type": "run" }),
        ),
        (
            "save_food_entry",
            json!({ "name": "番茄汤", "mealType": "dinner", "eatenAt": "2026-10-01T19:00:00+08:00",
                    "eatenPercent": 100, "confirmedByUser": true }),
        ),
        ("sync_now", json!({})),
        (
            "export_data",
            json!({ "startDate": "2026-10-01", "endDate": "2026-10-02" }),
        ),
    ] {
        let result = library.call(&AccessScope::TaskScoped, name, args);
        assert_eq!(result["isError"], true, "{name} 在 task 范围里应当被拒");
    }
    let db = Database::open_read_only(library.0.join("zepp.db")).unwrap();
    assert!(db.list_injuries().unwrap().is_empty());
    assert!(db.mcp_writes(10).unwrap().is_empty());
    assert!(!library.0.join("exports").exists());
}

#[test]
fn an_edit_only_changes_the_given_fields_and_the_desktop_can_undo_it() {
    let library = TestLibrary::empty();
    let created = library.call(
        &AccessScope::FullReadOnly,
        "save_injury",
        json!({ "title": "左膝疼", "bodyPart": "knee_l", "severity": 2, "startDate": "2026-10-01" }),
    );
    let id = ok(&created)["applied"]["targetId"]
        .as_str()
        .unwrap()
        .parse::<i64>()
        .unwrap();
    let healed = library.call(
        &AccessScope::FullReadOnly,
        "save_injury",
        json!({ "id": id, "endDate": "2026-10-20" }),
    );
    assert_eq!(ok(&healed)["applied"]["action"], "updated");

    let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
    let injury = &db.list_injuries().unwrap()[0].input;
    assert_eq!(injury.title, "左膝疼", "没传的字段沿用原值");
    assert_eq!(injury.end_date.as_deref(), Some("2026-10-20"));
    let ledger = db.mcp_writes(10).unwrap();
    assert_eq!(ledger.len(), 2);
    assert_eq!(ledger[0].tool, "save_injury");
    db.undo_mcp_write(ledger[0].id).unwrap();
    assert_eq!(db.list_injuries().unwrap()[0].input.end_date, None);

    // 不认识的 id、校验不过的值：报错，不写账。
    let missing = library.call(
        &AccessScope::FullReadOnly,
        "save_injury",
        json!({ "id": 999, "title": "不存在" }),
    );
    assert_eq!(missing["isError"], true);
    let bad = library.call(
        &AccessScope::FullReadOnly,
        "save_life_event",
        json!({ "title": "x", "category": "party", "startDate": "2026-10-01" }),
    );
    assert_eq!(bad["isError"], true);
    assert_eq!(db.mcp_writes(10).unwrap().len(), 2);
}

#[test]
fn export_writes_a_summary_file_into_the_exports_folder() {
    let library = TestLibrary::empty();
    let result = library.call(
        &AccessScope::FullReadOnly,
        "export_data",
        json!({ "startDate": "2026-10-01", "endDate": "2026-10-07" }),
    );
    let file = ok(&result)["file"].as_str().unwrap();
    assert!(file.starts_with("exports/"), "不返回本机绝对路径：{file}");
    let text = std::fs::read_to_string(library.0.join(file)).unwrap();
    assert!(serde_json::from_str::<Value>(&text).is_ok());
    let bad = library.call(
        &AccessScope::FullReadOnly,
        "export_data",
        json!({ "startDate": "2026-10-01", "endDate": "2026-10-07", "types": ["nope"] }),
    );
    assert_eq!(bad["isError"], true);
}

/// 只有头的最小 JPEG（64×48），够认出尺寸。
const TINY_JPEG: &[u8] = &[
    0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 48, 0, 64, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0,
    63, 0, 1, 2, 3, 0xff, 0xd9,
];

#[test]
fn a_meal_is_read_with_its_photo_and_corrected_only_after_the_user_agreed() {
    use zeppbridge_core::storage::food_photos::{encode_base64, store_photo};

    let library = TestLibrary::empty();
    let full = &AccessScope::FullReadOnly;
    let id = {
        let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
        let entry = serde_json::from_value(json!({
            "name": "照烧鸡肉饭", "mealType": "lunch", "eatenAt": "2026-10-01T12:30:00+08:00",
            "servings": 1.0, "eatenPercent": 80.0, "origin": "ai_paste",
            "nutrients": {
                "intake_calories": { "value": 650.0, "source": "merchant" },
                "intake_protein_g": { "value": 40.0, "source": "ai_estimate" }
            }
        }))
        .unwrap();
        let photo = store_photo(&library.0, TINY_JPEG, TINY_JPEG).unwrap();
        db.save_food_entries(&[entry], Some(&photo), Utc::now())
            .unwrap()
            .unwrap()
            .ids[0]
    };

    let read = library.call(full, "get_food_entry", json!({ "id": id }));
    let payload = ok(&read);
    assert_eq!(payload["entry"]["eatenNutrients"]["intake_calories"], 520.0);
    assert!(payload["entry"]["eatenNutrients"]
        .get("intake_fat_g")
        .is_none());
    assert_eq!(payload["photo"]["width"], 64);
    let image = &read["content"][1];
    assert_eq!(image["type"], "image");
    assert_eq!(image["mimeType"], "image/jpeg");
    assert_eq!(image["data"], encode_base64(TINY_JPEG));
    assert_eq!(payload.as_object().unwrap().len(), 6, "图不在 JSON 文本里");
    let plain = library.call(
        full,
        "get_food_entry",
        json!({ "id": id, "includePhoto": false }),
    );
    assert_eq!(plain["content"].as_array().unwrap().len(), 1);
    let refused = library.call(
        &AccessScope::TaskScoped,
        "get_food_entry",
        json!({ "id": id }),
    );
    assert_eq!(refused["isError"], true);

    let fix = json!({ "id": id, "nutrients": { "intake_calories": 700, "intake_protein_g": 40 } });
    let unasked = library.call(full, "save_food_entry", fix.clone());
    assert_eq!(unasked["isError"], true, "没有用户确认不写");
    let mut agreed = fix;
    agreed["confirmedByUser"] = json!(true);
    let saved = library.call(full, "save_food_entry", agreed);
    let entry = &ok(&saved)["entry"];
    assert_eq!(entry["nutrients"]["intake_calories"]["value"], 700.0);
    assert_eq!(
        entry["nutrients"]["intake_calories"]["source"],
        "ai_reviewed"
    );
    assert_eq!(
        entry["nutrients"]["intake_protein_g"]["source"], "ai_estimate",
        "没改的数还是原来的来源"
    );
    assert_eq!(entry["eatenPercent"], 80.0);

    let added = library.call(
        full,
        "save_food_entry",
        json!({ "name": "番茄汤", "mealType": "dinner", "eatenAt": "2026-10-01T19:00:00+08:00",
                "confirmedByUser": true }),
    );
    assert_eq!(added["isError"], true, "没问过吃了多少不能新增");

    let db = Database::open_migrated(&library.0.join("zepp.db")).unwrap();
    let ledger = db.mcp_writes(10).unwrap();
    assert_eq!(ledger.len(), 1);
    db.undo_mcp_write(ledger[0].id).unwrap();
    let day = chrono::NaiveDate::from_ymd_opt(2026, 10, 1).unwrap();
    assert_eq!(db.food_day(day).unwrap().totals["intake_calories"], 520.0);
}

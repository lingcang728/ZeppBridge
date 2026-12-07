//! 饮食日合计从全部留存报文算（#176）。读数、编号、食物名都是虚构的。

use super::*;
use serde_json::{json, Value};

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

/// 一条样本：编号、食物名、进食时间（UTC）、热量。碳水取热量的十分之一。
fn meal(id: &str, name: &str, time: &str, energy: f64) -> Value {
    json!({
        "foodLogId": id, "foodName": name, "mealtime": at(time).timestamp_millis(),
        "energy": energy, "carbohydrates": energy / 10.0, "mealType": 1
    })
}

/// 云端的日桶：时间戳是 UTC 零点，时区随账号。
fn bucket(day: &str, samples: Vec<Value>) -> Value {
    json!({
        "timestamp": at(&format!("{day}T00:00:00Z")).timestamp_millis(),
        "value": {"timeZone": "1,Europe/Athens", "samples": samples}
    })
}

fn slice(start: &str, end: &str, items: Vec<Value>) -> RawRecord {
    let (start, end) = (at(start), at(end));
    RawRecord {
        stream: "wellness".into(),
        source_key: format!(
            "wellness:food:v2_events:{}:{}",
            start.format("%Y-%m-%d"),
            end.format("%Y-%m-%d")
        ),
        source_scope: SourceScope::UserFused,
        device_id: None,
        start_utc: start,
        end_utc: Some(end),
        payload: json!({ "items": items }),
        capability: CapabilityStatus::Unverified,
    }
}

fn persist(db: &Database, record: &RawRecord) {
    db.persist_fetched_record(record).unwrap();
}

fn set_fetched(db: &Database, record: &RawRecord, fetched: &str) {
    let changed = db
        .conn
        .execute(
            "UPDATE raw_records SET fetched_at = ?2 WHERE source_key = ?1",
            params![record.source_key, at(fetched).to_rfc3339()],
        )
        .unwrap();
    assert_eq!(changed, 1);
}

fn total(db: &Database, metric: &str, date: &str) -> Option<f64> {
    db.conn
        .query_row(
            "SELECT value FROM daily_metrics WHERE metric = ?1 AND date = ?2",
            params![metric, date],
            |row| row.get(0),
        )
        .optional()
        .unwrap()
}

fn calories(db: &Database, date: &str) -> Option<f64> {
    total(db, "intake_calories", date)
}

fn all_rows(db: &Database) -> Vec<(String, String, f64)> {
    let mut stmt = db
        .conn
        .prepare("SELECT date, metric, value FROM daily_metrics ORDER BY date, metric")
        .unwrap();
    let rows = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap();
    rows.map(|row| row.unwrap()).collect()
}

fn replay(db: &Database) {
    db.set_app_meta("normalizer_revision", "older").unwrap();
    db.reprocess_raw_records_if_needed().unwrap().unwrap();
}

/// 雅典 11 月 27 日的餐落在两个 UTC 日桶里：00:53（UTC 前一天 22:53）和 10:00。
fn evening() -> RawRecord {
    slice(
        "2026-11-20T15:00:00Z",
        "2026-11-26T23:30:00Z",
        vec![bucket(
            "2026-11-26",
            vec![meal("a", "Bread", "2026-11-26T22:53:00Z", 700.0)],
        )],
    )
}

fn morning() -> RawRecord {
    slice(
        "2026-11-26T23:30:00Z",
        "2026-11-27T15:00:00Z",
        vec![bucket(
            "2026-11-27",
            vec![meal("b", "Yogurt", "2026-11-27T08:00:00Z", 300.0)],
        )],
    )
}

#[test]
fn a_local_day_split_over_two_slices_is_summed_in_either_order() {
    for records in [[evening(), morning()], [morning(), evening()]] {
        let db = Database::in_memory().unwrap();
        for record in &records {
            persist(&db, record);
        }
        assert_eq!(calories(&db, "2026-11-27"), Some(1000.0));
        assert_eq!(total(&db, "intake_carbs_g", "2026-11-27"), Some(100.0));
        // 重放是另一条路，结果必须一样；再同步一遍同样的内容也不变。
        let rows = all_rows(&db);
        replay(&db);
        assert_eq!(all_rows(&db), rows);
        for record in &records {
            persist(&db, record);
        }
        assert_eq!(all_rows(&db), rows);
    }
}

#[test]
fn a_replay_repairs_a_total_an_older_version_overwrote() {
    let db = Database::in_memory().unwrap();
    persist(&db, &evening());
    persist(&db, &morning());
    db.conn
        .execute(
            "UPDATE daily_metrics SET value = 300 WHERE metric = 'intake_calories'",
            [],
        )
        .unwrap();
    replay(&db);
    assert_eq!(calories(&db, "2026-11-27"), Some(1000.0));
}

#[test]
fn overlapping_slices_count_each_meal_once() {
    let db = Database::in_memory().unwrap();
    persist(&db, &evening());
    persist(&db, &morning());
    // 次日的窗口把两个桶都罩住了，而且多了一餐。
    persist(
        &db,
        &slice(
            "2026-11-24T16:00:00Z",
            "2026-11-27T16:00:00Z",
            vec![
                bucket(
                    "2026-11-26",
                    vec![meal("a", "Bread", "2026-11-26T22:53:00Z", 700.0)],
                ),
                bucket(
                    "2026-11-27",
                    vec![
                        meal("b", "Yogurt", "2026-11-27T08:00:00Z", 300.0),
                        meal("c", "Soup", "2026-11-27T15:30:00Z", 200.0),
                    ],
                ),
            ],
        ),
    );
    assert_eq!(calories(&db, "2026-11-27"), Some(1200.0));
    replay(&db);
    assert_eq!(calories(&db, "2026-11-27"), Some(1200.0));
}

#[test]
fn foods_sharing_one_log_id_all_count_and_all_list() {
    let db = Database::in_memory().unwrap();
    let today = Utc::now().date_naive();
    let day = today.to_string();
    let noon = format!("{day}T09:00:00Z");
    // 一次拍照识别出的三样：同一个编号，其中两样连名字、时间、热量都相同。
    let record = slice(
        &format!("{}T00:00:00Z", today - Duration::days(2)),
        &format!("{}T00:00:00Z", today + Duration::days(1)),
        vec![bucket(
            &day,
            vec![
                meal("photo", "Egg", &noon, 80.0),
                meal("photo", "Egg", &noon, 80.0),
                meal("photo", "Toast", &noon, 120.0),
            ],
        )],
    );
    persist(&db, &record);
    assert_eq!(calories(&db, &day), Some(280.0));
    let entries = db.food_entries(7).unwrap();
    let listed: f64 = entries
        .iter()
        .map(|entry| entry.nutrients["intake_calories"])
        .sum();
    assert_eq!(entries.len(), 3, "列表不能按编号吞掉同餐的食物");
    assert_eq!(listed, 280.0, "列表合计和日合计是同一套合并");
}

#[test]
fn an_edited_or_deleted_meal_does_not_come_back_from_an_older_snapshot() {
    let db = Database::in_memory().unwrap();
    let old = slice(
        "2026-11-20T15:00:00Z",
        "2026-11-27T15:00:00Z",
        vec![bucket(
            "2026-11-27",
            vec![
                meal("a", "Rice", "2026-11-27T08:00:00Z", 500.0),
                meal("b", "Cake", "2026-11-27T10:00:00Z", 400.0),
                meal("c", "Tea", "2026-11-27T20:00:00Z", 50.0),
            ],
        )],
    );
    persist(&db, &old);
    assert_eq!(calories(&db, "2026-11-27"), Some(950.0));
    // 改了一餐的名字、时间和份量，删了一餐，又删了提前记的晚上那一餐。
    let new = slice(
        "2026-11-21T16:00:00Z",
        "2026-11-27T16:00:00Z",
        vec![bucket(
            "2026-11-27",
            vec![meal("a", "Brown rice", "2026-11-27T09:00:00Z", 450.0)],
        )],
    );
    persist(&db, &new);
    set_fetched(&db, &old, "2026-11-27T15:01:00Z");
    set_fetched(&db, &new, "2026-11-27T16:01:00Z");
    replay(&db);
    assert_eq!(calories(&db, "2026-11-27"), Some(450.0));

    // 最后一餐也删了：桶还在、没有样本，这一天不该再有合计。
    let emptied = slice(
        "2026-11-22T17:00:00Z",
        "2026-11-27T17:00:00Z",
        vec![bucket("2026-11-27", vec![])],
    );
    persist(&db, &emptied);
    set_fetched(&db, &emptied, "2026-11-27T17:01:00Z");
    replay(&db);
    assert!(all_rows(&db).is_empty(), "{:?}", all_rows(&db));
}

#[test]
fn the_same_key_refetched_without_a_meal_drops_it() {
    let db = Database::in_memory().unwrap();
    let with = |samples| {
        slice(
            "2026-11-24T16:00:00Z",
            "2026-11-27T16:00:00Z",
            vec![bucket("2026-11-27", samples)],
        )
    };
    let kept = meal("a", "Rice", "2026-11-27T08:00:00Z", 500.0);
    persist(
        &db,
        &with(vec![
            kept.clone(),
            meal("b", "Cake", "2026-11-27T10:00:00Z", 400.0),
        ]),
    );
    assert_eq!(calories(&db, "2026-11-27"), Some(900.0));
    persist(&db, &with(vec![kept]));
    assert_eq!(calories(&db, "2026-11-27"), Some(500.0));
}

/// 加一餐、被另一份报文记下、又删掉：第一份报文重拉回来一字不差，走的是「内容没变」
/// 的快路，合计照样要跟着回来。
#[test]
fn an_unchanged_refetch_still_becomes_the_newest_snapshot() {
    let db = Database::in_memory().unwrap();
    let rice = meal("a", "Rice", "2026-11-27T08:00:00Z", 500.0);
    let cake = meal("b", "Cake", "2026-11-27T10:00:00Z", 400.0);
    let first = slice(
        "2026-11-24T16:00:00Z",
        "2026-11-27T16:00:00Z",
        vec![bucket("2026-11-27", vec![rice.clone()])],
    );
    persist(&db, &first);
    set_fetched(&db, &first, "2026-11-27T16:01:00Z");
    let second = slice(
        "2026-11-25T16:15:00Z",
        "2026-11-27T16:15:00Z",
        vec![bucket("2026-11-27", vec![rice, cake])],
    );
    persist(&db, &second);
    set_fetched(&db, &second, "2026-11-27T16:16:00Z");
    assert_eq!(calories(&db, "2026-11-27"), Some(900.0));
    persist(&db, &first);
    assert_eq!(calories(&db, "2026-11-27"), Some(500.0));

    // 空桶也一样：它没有写下任何一行，但「桶空了」仍然是最新的说法。
    let db = Database::in_memory().unwrap();
    let empty = slice(
        "2026-11-24T16:00:00Z",
        "2026-11-27T16:00:00Z",
        vec![bucket("2026-11-27", vec![])],
    );
    persist(&db, &empty);
    set_fetched(&db, &empty, "2026-11-27T16:01:00Z");
    persist(&db, &second);
    set_fetched(&db, &second, "2026-11-27T16:16:00Z");
    assert_eq!(calories(&db, "2026-11-27"), Some(900.0));
    persist(&db, &empty);
    assert_eq!(calories(&db, "2026-11-27"), None);
}

#[test]
fn a_bucket_outside_the_newer_window_is_not_treated_as_deleted() {
    let db = Database::in_memory().unwrap();
    persist(&db, &evening());
    persist(&db, &morning());
    // 新报文的窗口从 26 日零点之后开始，按桶的时间戳取不到 26 日的桶。
    persist(
        &db,
        &slice(
            "2026-11-26T15:30:00Z",
            "2026-11-27T15:30:00Z",
            vec![bucket(
                "2026-11-27",
                vec![meal("b", "Yogurt", "2026-11-27T08:00:00Z", 300.0)],
            )],
        ),
    );
    assert_eq!(calories(&db, "2026-11-27"), Some(1000.0));
    // 一份空响应同样不是删除。
    persist(
        &db,
        &slice("2026-11-25T18:00:00Z", "2026-11-27T18:00:00Z", vec![]),
    );
    assert_eq!(calories(&db, "2026-11-27"), Some(1000.0));
}

#[test]
fn meals_trimmed_by_the_request_window_are_kept() {
    let db = Database::in_memory().unwrap();
    let old = slice(
        "2026-11-13T15:00:00Z",
        "2026-11-20T23:00:00Z",
        vec![bucket(
            "2026-11-20",
            vec![
                meal("a", "Rice", "2026-11-20T08:00:00Z", 500.0),
                meal("b", "Cake", "2026-11-20T18:00:00Z", 400.0),
            ],
        )],
    );
    persist(&db, &old);
    // 若云端按窗口裁掉桶里的餐，窗口之外那一餐不在报文里不等于被删。
    let trimmed = slice(
        "2026-11-20T16:00:00Z",
        "2026-11-27T16:00:00Z",
        vec![bucket(
            "2026-11-20",
            vec![meal("b", "Cake", "2026-11-20T18:00:00Z", 400.0)],
        )],
    );
    persist(&db, &trimmed);
    assert_eq!(calories(&db, "2026-11-20"), Some(900.0));
}

#[test]
fn a_meal_that_moves_to_another_bucket_is_not_counted_twice() {
    let db = Database::in_memory().unwrap();
    let sample = meal("a", "Rice", "2026-11-26T22:53:00Z", 500.0);
    persist(
        &db,
        &slice(
            "2026-11-20T15:00:00Z",
            "2026-11-26T23:30:00Z",
            vec![bucket("2026-11-26", vec![sample.clone()])],
        ),
    );
    persist(
        &db,
        &slice(
            "2026-11-26T15:00:00Z",
            "2026-11-27T15:00:00Z",
            vec![bucket("2026-11-27", vec![sample])],
        ),
    );
    assert_eq!(calories(&db, "2026-11-27"), Some(500.0));
}

/// 保留期最早那一天的餐，可能在一份 UTC 窗口已经过期的报文里，而合计行指的是另一份。
#[test]
fn retention_cleanup_never_shrinks_a_kept_day() {
    let db = Database::in_memory().unwrap();
    let now = Utc::now();
    let cutoff = now - Duration::days(30);
    let today = crate::contract::health_today(None, now);
    let kept_day = (today - Duration::days(30)).to_string();
    let item = |id: &str, energy: f64, time: DateTime<Utc>| {
        let mut sample = meal(id, "Rice", &time.to_rfc3339(), energy);
        sample["date"] = json!(kept_day);
        json!({
            "timestamp": time.timestamp_millis(),
            "value": {"timeZone": "UTC", "samples": [sample]}
        })
    };
    let window = |start: DateTime<Utc>, end: DateTime<Utc>, items| {
        slice(&start.to_rfc3339(), &end.to_rfc3339(), items)
    };
    let expired = window(
        cutoff - Duration::days(7),
        cutoff - Duration::hours(1),
        vec![item("a", 500.0, cutoff - Duration::hours(20))],
    );
    let crossing = window(
        cutoff - Duration::hours(1),
        cutoff + Duration::days(6),
        vec![item("b", 300.0, cutoff + Duration::minutes(5))],
    );
    persist(&db, &expired);
    persist(&db, &crossing);
    // 早就整段过期、不挨着保留期的那一份照旧清掉。
    let ancient = window(
        cutoff - Duration::days(20),
        cutoff - Duration::days(13),
        vec![],
    );
    persist(&db, &ancient);
    assert_eq!(calories(&db, &kept_day), Some(800.0));
    let referenced: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(DISTINCT raw_record_id) FROM daily_metrics",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(referenced, 1, "合计行只指得住一份报文，前提要成立");

    db.cleanup_old_data(30).unwrap();
    assert_eq!(calories(&db, &kept_day), Some(800.0));
    assert_eq!(db.raw_record_count().unwrap(), 2);
    replay(&db);
    assert_eq!(calories(&db, &kept_day), Some(800.0));
    assert_eq!(db.food_entries(40).unwrap().len(), 2);
}

/// 报文已经不在了的日子，重算不动它。
#[test]
fn totals_without_a_retained_payload_are_left_alone() {
    let db = Database::in_memory().unwrap();
    db.conn
        .execute(
            "INSERT INTO daily_metrics(date, metric, value, unit, source_scope)
             VALUES ('2026-11-25', 'intake_calories', 1800, 'kcal', 'user_fused')",
            [],
        )
        .unwrap();
    persist(&db, &evening());
    assert_eq!(calories(&db, "2026-11-25"), Some(1800.0));
    replay(&db);
    assert_eq!(calories(&db, "2026-11-25"), Some(1800.0));
}

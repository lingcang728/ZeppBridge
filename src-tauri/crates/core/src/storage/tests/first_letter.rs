//! 迁移 v56：`data_letters` 允许第一封来信，数据原样搬；升级上来的老库标记跳过。

use super::*;

/// v44–v55 的 `data_letters`：把新库的这张表换回旧定义，再塞两封旧信。
fn back_to_v55(db: &Database, letters: bool) {
    db.conn
        .execute_batch(
            "DROP TABLE data_letters;
             CREATE TABLE data_letters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL CHECK(kind IN ('weekly', 'capsule')),
                period_key TEXT UNIQUE,
                written_at TEXT NOT NULL,
                open_on TEXT,
                opened_at TEXT,
                note TEXT NOT NULL DEFAULT '',
                body TEXT NOT NULL
             );
             CREATE INDEX idx_data_letters_kind ON data_letters(kind, id);
             PRAGMA user_version = 55;",
        )
        .unwrap();
    if letters {
        db.conn
            .execute_batch(
                "INSERT INTO data_letters VALUES(3, 'weekly', 'weekly:2026-10-25', '2026-10-26T08:00:00Z', NULL, NULL, '', '{\"a\":1}');
                 INSERT INTO data_letters VALUES(7, 'capsule', NULL, '2026-10-27T08:00:00Z', '2027-10-27', NULL, 'sealed words', '{}');
                 INSERT INTO data_letters VALUES(9, 'capsule', NULL, '2026-10-28T08:00:00Z', '2027-10-28', NULL, 'gone', '{}');
                 DELETE FROM data_letters WHERE id = 9;",
            )
            .unwrap();
    }
}

fn rows(db: &Database) -> Vec<String> {
    let mut stmt = db
        .conn
        .prepare(
            "SELECT json_array(id, kind, period_key, written_at, open_on, opened_at, note, body)
             FROM data_letters ORDER BY id",
        )
        .unwrap();
    let rows = stmt.query_map([], |row| row.get(0)).unwrap();
    rows.collect::<std::result::Result<_, _>>().unwrap()
}

fn marker(db: &Database) -> Option<String> {
    db.get_app_meta(FIRST_LETTER_META_KEY).unwrap()
}

#[test]
fn v56_keeps_every_letter_and_allows_the_first_one() {
    let db = Database::in_memory().unwrap();
    back_to_v55(&db, true);
    let before = rows(&db);
    assert_eq!(before.len(), 2);
    // 重跑一遍也一样：不重复搬、不丢行。
    for _ in 0..2 {
        db.migrate().unwrap();
        assert_eq!(rows(&db), before);
    }
    let version: i64 = db
        .conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap();
    assert_eq!(version, CURRENT_SCHEMA_VERSION);
    let index: bool = db
        .conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_data_letters_kind')",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(index);
    db.conn
        .execute(
            "INSERT INTO data_letters(kind, period_key, written_at, body) VALUES('first', 'first', 'x', '{}')",
            [],
        )
        .unwrap();
    // 自增序号跟着搬：删过的 9 号不会被重新用上。
    assert_eq!(db.conn.last_insert_rowid(), 10);
    assert!(db
        .conn
        .execute(
            "INSERT INTO data_letters(kind, written_at, body) VALUES('other', 'x', '{}')",
            [],
        )
        .is_err());
}

#[test]
fn an_upgraded_library_that_was_in_use_is_skipped() {
    // 信匣里已有信。
    let db = Database::in_memory().unwrap();
    back_to_v55(&db, true);
    db.migrate().unwrap();
    assert_eq!(marker(&db).as_deref(), Some(FIRST_LETTER_SKIPPED));

    // 同步成功过，一封信都没有。
    let db = Database::in_memory().unwrap();
    back_to_v55(&db, false);
    db.record_cloud_sync("2026-09-12T00:00:00Z", "updated", 1)
        .unwrap();
    db.migrate().unwrap();
    assert_eq!(marker(&db).as_deref(), Some(FIRST_LETTER_SKIPPED));
    let today = Local::now().date_naive();
    assert!(!db.ensure_first_letter(today, Utc::now()).unwrap());

    // 更早的库没有同步时间，但存着云端报文。
    let db = Database::in_memory().unwrap();
    back_to_v55(&db, false);
    db.conn.execute_batch("INSERT INTO raw_records(stream, source_key, source_scope, start_utc, payload, payload_hash, fetched_at) VALUES('workouts', 'a', 'unknown', '2026-09-12T00:00:00Z', '{}', 'test', '2026-09-12T00:00:00Z');").unwrap();
    db.migrate().unwrap();
    assert_eq!(marker(&db).as_deref(), Some(FIRST_LETTER_SKIPPED));
}

#[test]
fn new_libraries_and_never_synced_ones_are_not_skipped() {
    let db = Database::in_memory().unwrap();
    assert_eq!(marker(&db), None, "全新的库");
    // 新库同步过以后再启动，不会被当成老库。
    db.record_cloud_sync("2026-09-12T00:00:00Z", "updated", 1)
        .unwrap();
    db.migrate().unwrap();
    assert_eq!(marker(&db), None);

    let db = Database::in_memory().unwrap();
    back_to_v55(&db, false);
    db.migrate().unwrap();
    assert_eq!(marker(&db), None, "从没同步过的旧库");
}

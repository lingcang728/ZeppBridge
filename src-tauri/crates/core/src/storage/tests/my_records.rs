use super::*;
use crate::storage::my_records::{MY_RECORDS_FORMAT, MY_RECORD_TABLES};

#[test]
fn takes_every_user_table_and_unopened_capsules_with_their_words() {
    let db = Database::in_memory().unwrap();
    db.conn
        .execute(
            "INSERT INTO data_letters(kind, note, body, written_at, open_on)
             VALUES('capsule', 'words for later', '{}', '2026-01-01T00:00:00Z', '2036-01-01')",
            [],
        )
        .unwrap();
    let unopened = db.conn.last_insert_rowid();

    let export = db.export_my_records(ts()).unwrap();
    assert_eq!(export["format"], MY_RECORDS_FORMAT);
    // 每一张表都在（新库里也都建了），一张都不能悄悄漏掉。
    for table in MY_RECORD_TABLES {
        assert!(export["tables"][table].is_array(), "{table}");
    }
    // 没到开封日的胶囊也要带着原文：应用里已经没有别的地方能打开它。
    let letters = export["tables"]["data_letters"].as_array().unwrap();
    let row = letters.iter().find(|l| l["id"] == unopened).unwrap();
    assert_eq!(row["note"], "words for later");
    assert_eq!(row["open_on"], "2036-01-01");
    assert_eq!(row["opened_at"], serde_json::Value::Null);
    assert!(row.get("sealed").is_none());
}

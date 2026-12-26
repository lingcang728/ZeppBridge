//! 自己记的饮食和 Zepp 的饮食报文合在一起（v67）。读数、编号、食物名都是虚构的。

use super::*;
use crate::storage::food_local::{
    FoodEntryInput, FoodNutrient, FoodProfile, FoodRejected, NutrientSource,
};
use crate::storage::food_photos::{self, PhotoKind};
use crate::storage::mcp_writes::{McpChange, UndoOutcome};
use serde_json::json;

const DAY: &str = "2026-11-27";

fn day(text: &str) -> NaiveDate {
    NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
}

fn now() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 11, 28, 12, 0, 0).unwrap()
}

/// 一份：650 kcal、蛋白质 42.5 g；脂肪和碳水没有读数。
fn bowl(at: &str, percent: f64) -> FoodEntryInput {
    let nutrient = |value, source| FoodNutrient { value, source };
    FoodEntryInput {
        profile: FoodProfile {
            name: "照烧鸡肉饭".into(),
            category: Some("rice-bowl".into()),
            nutrients: [
                (
                    "intake_calories".to_string(),
                    nutrient(650.0, NutrientSource::Merchant),
                ),
                (
                    "intake_protein_g".to_string(),
                    nutrient(42.5, NutrientSource::AiEstimate),
                ),
            ]
            .into_iter()
            .collect(),
            ..Default::default()
        },
        meal_type: "lunch".into(),
        eaten_at: at.into(),
        servings: 1.0,
        eaten_percent: percent,
        confidence: None,
        origin: "ai_paste".into(),
    }
}

/// 一份 Zepp 报文：11 月 27 日的一餐。
fn cloud(energy: f64) -> RawRecord {
    let at = Utc.with_ymd_and_hms(2026, 11, 27, 8, 0, 0).unwrap();
    RawRecord {
        stream: "wellness".into(),
        source_key: "wellness:food:v2_events:2026-11-26:2026-11-28".into(),
        source_scope: SourceScope::UserFused,
        device_id: None,
        start_utc: at - Duration::days(1),
        end_utc: Some(at + Duration::days(1)),
        payload: json!({"items": [{
            "timestamp": Utc.with_ymd_and_hms(2026, 11, 27, 0, 0, 0).unwrap().timestamp_millis(),
            "value": {"timeZone": "1,Europe/Athens", "samples": [{
                "foodLogId": "z1", "foodName": "Yogurt", "mealtime": at.timestamp_millis(),
                "energy": energy, "fat": 9.0, "mealType": 1
            }]}
        }]}),
        capability: CapabilityStatus::Unverified,
    }
}

fn total(db: &Database, metric: &str) -> Option<f64> {
    db.conn
        .query_row(
            "SELECT value FROM daily_metrics WHERE metric = ?1 AND date = ?2",
            params![metric, DAY],
            |row| row.get(0),
        )
        .optional()
        .unwrap()
}

fn calories(db: &Database) -> Option<f64> {
    total(db, "intake_calories")
}

fn save(db: &Database, entries: &[FoodEntryInput]) -> crate::storage::food_local::FoodSaved {
    db.save_food_entries(entries, None, now()).unwrap().unwrap()
}

/// 列表里的热量之和与日合计永远是同一个数。
fn assert_list_matches_total(db: &Database) {
    let listed: f64 = db
        .food_day(day(DAY))
        .unwrap()
        .items
        .iter()
        .filter(|item| !item.hidden)
        .filter_map(|item| item.entry.nutrients.get("intake_calories"))
        .sum();
    assert!((listed - calories(db).unwrap_or(0.0)).abs() < 1e-6);
}

#[test]
fn import_then_sync_the_same_day_then_undo_keeps_every_total_right() {
    let db = Database::in_memory().unwrap();
    let saved = save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    assert_eq!(calories(&db), Some(520.0));
    assert_eq!(total(&db, "intake_protein_g"), Some(34.0));
    assert_eq!(total(&db, "intake_fat_g"), None, "没有读数不写 0");
    assert_list_matches_total(&db);

    db.persist_fetched_record(&cloud(300.0)).unwrap();
    assert_eq!(calories(&db), Some(820.0));
    assert_eq!(total(&db, "intake_fat_g"), Some(9.0));
    assert_list_matches_total(&db);
    // 重新同步同样的内容、整库重放，都不会把本机那份再加一遍。
    db.persist_fetched_record(&cloud(300.0)).unwrap();
    db.set_app_meta("normalizer_revision", "older").unwrap();
    db.reprocess_raw_records_if_needed().unwrap().unwrap();
    assert_eq!(calories(&db), Some(820.0));

    assert!(db.undo_food_batch(saved.batch_id, now()).unwrap().is_some());
    assert_eq!(calories(&db), Some(300.0));
    assert_eq!(total(&db, "intake_protein_g"), None);
    assert_eq!(total(&db, "intake_fat_g"), Some(9.0));
    assert_list_matches_total(&db);
    assert!(db.undo_food_batch(saved.batch_id, now()).unwrap().is_none());
}

#[test]
fn a_local_only_day_disappears_with_its_batch() {
    let db = Database::in_memory().unwrap();
    let saved = save(
        &db,
        &[
            bowl("2026-11-27T12:30:00+02:00", 100.0),
            bowl("2026-11-27T12:30:00+02:00", 50.0),
        ],
    );
    assert_eq!(calories(&db), Some(975.0));
    db.delete_food_entry(saved.ids[1], now()).unwrap().unwrap();
    assert_eq!(calories(&db), Some(650.0));
    db.undo_import_batch(saved.batch_id, now()).unwrap();
    assert_eq!(calories(&db), None);
    let parts: i64 = db
        .conn
        .query_row("SELECT COUNT(*) FROM food_day_parts", [], |row| row.get(0))
        .unwrap();
    assert_eq!(parts, 0);
}

#[test]
fn a_cloud_total_whose_payload_is_gone_survives_adding_and_undoing_a_meal() {
    let db = Database::in_memory().unwrap();
    db.persist_fetched_record(&cloud(300.0)).unwrap();
    db.conn
        .execute("UPDATE daily_metrics SET raw_record_id = NULL", [])
        .unwrap();
    db.conn.execute("DELETE FROM raw_records", []).unwrap();

    let saved = save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    assert_eq!(calories(&db), Some(820.0));
    // 再改一次：云端那份不能被当成本机的一起算两遍。
    let mut edited = bowl("2026-11-27T12:30:00+02:00", 100.0);
    edited.profile.name = "照烧鸡肉饭（大）".into();
    db.update_food_entry(saved.ids[0], &edited, now())
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(calories(&db), Some(950.0));
    db.undo_food_batch(saved.batch_id, now()).unwrap();
    assert_eq!(calories(&db), Some(300.0));
    assert_eq!(total(&db, "intake_fat_g"), Some(9.0));
}

#[test]
fn hiding_the_duplicate_zepp_entry_takes_it_out_of_the_total_and_back() {
    let db = Database::in_memory().unwrap();
    db.persist_fetched_record(&cloud(500.0)).unwrap();
    save(&db, &[bowl("2026-11-27T10:00:00+02:00", 80.0)]);
    let items = db.food_day(day(DAY)).unwrap().items;
    let key = items
        .iter()
        .filter_map(|item| item.entry.entry_key.clone())
        .find(|key| key.starts_with("zepp:"))
        .unwrap();
    assert!(db.set_food_hidden(day(DAY), &key, true).unwrap());
    assert_eq!(calories(&db), Some(520.0));
    assert_eq!(total(&db, "intake_fat_g"), None);
    // 云端改了热量，再同步一次：隐藏仍然有效。
    db.persist_fetched_record(&cloud(480.0)).unwrap();
    assert_eq!(calories(&db), Some(520.0));
    assert_eq!(db.food_day(day(DAY)).unwrap().items.len(), 2, "还能放回来");
    assert_list_matches_total(&db);
    assert!(db.set_food_hidden(day(DAY), &key, false).unwrap());
    assert_eq!(calories(&db), Some(1000.0));
    assert!(!db.set_food_hidden(day(DAY), "zepp:nothing", true).unwrap());
}

#[test]
fn moving_a_meal_to_another_day_updates_both_days() {
    let db = Database::in_memory().unwrap();
    let saved = save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    db.update_food_entry(
        saved.ids[0],
        &bowl("2026-11-26T19:00:00+02:00", 80.0),
        now(),
    )
    .unwrap()
    .unwrap();
    assert_eq!(calories(&db), None);
    let day_before = db.food_day(day("2026-11-26")).unwrap();
    assert_eq!(day_before.totals["intake_calories"], 520.0);
    assert_eq!(
        day_before.items[0].local.as_ref().unwrap().date,
        "2026-11-26"
    );
}

#[test]
fn retention_drops_the_cloud_share_and_keeps_what_the_user_logged() {
    let db = Database::in_memory().unwrap();
    db.persist_fetched_record(&cloud(300.0)).unwrap();
    save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    db.conn
        .execute("DELETE FROM daily_metrics WHERE date < '2026-12-01'", [])
        .unwrap();
    db.keep_local_intake_before("2026-12-01").unwrap();
    assert_eq!(calories(&db), Some(520.0));
    assert_eq!(total(&db, "intake_fat_g"), None);
}

#[test]
fn implausible_or_unknown_input_is_refused_before_anything_is_written() {
    let db = Database::in_memory().unwrap();
    let good = bowl("2026-11-27T12:30:00+02:00", 80.0);
    let refuse = |change: &dyn Fn(&mut FoodEntryInput)| {
        let mut entry = good.clone();
        change(&mut entry);
        db.save_food_entries(&[good.clone(), entry], None, now())
            .unwrap()
            .unwrap_err()
    };
    assert_eq!(
        refuse(&|e| e.profile.name = "  ".into()),
        FoodRejected::Name
    );
    assert_eq!(refuse(&|e| e.eaten_at = "12:30".into()), FoodRejected::Time);
    assert_eq!(
        refuse(&|e| e.eaten_at = "2026-12-05T12:00:00+00:00".into()),
        FoodRejected::Future
    );
    assert_eq!(refuse(&|e| e.eaten_percent = 0.0), FoodRejected::Amount);
    assert_eq!(
        refuse(&|e| e
            .profile
            .nutrients
            .get_mut("intake_calories")
            .unwrap()
            .value = 65_000.0),
        FoodRejected::Range
    );
    assert_eq!(
        refuse(&|e| e.meal_type = "brunch".into()),
        FoodRejected::Field
    );
    assert_eq!(calories(&db), None);
    // 不认识的大类只影响配图，照收。
    let mut odd = good.clone();
    odd.profile.category = Some("moon-rock".into());
    let saved = save(&db, &[odd]);
    let entry = db.food_local_entry(saved.ids[0]).unwrap().unwrap();
    assert_eq!(entry.input.profile.category, None);
}

#[test]
fn favorites_come_first_and_recent_meals_are_listed_once_by_how_often() {
    let db = Database::in_memory().unwrap();
    let mut soup = bowl("2026-11-26T19:00:00+02:00", 100.0);
    soup.profile.name = "番茄汤".into();
    save(&db, &[soup.clone(), soup.clone()]);
    save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    let list = db.food_quick_list(day("2026-11-28")).unwrap();
    let names: Vec<_> = list.recent.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["番茄汤", "照烧鸡肉饭"], "吃过两次的在前");

    let id = db
        .save_food_favorite(&soup.profile, now())
        .unwrap()
        .unwrap();
    let again = db
        .save_food_favorite(&soup.profile, now())
        .unwrap()
        .unwrap();
    let list = db.food_quick_list(day("2026-11-28")).unwrap();
    assert_eq!(list.favorites.len(), 1, "同名同规格的只留一份");
    assert_eq!(list.recent.len(), 1);
    assert!(!db.delete_food_favorite(id).unwrap());
    assert!(db.delete_food_favorite(again).unwrap());
}

#[test]
fn an_ai_correction_is_in_the_ledger_and_can_be_undone() {
    let db = Database::in_memory().unwrap();
    let saved = save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    let mut fixed = bowl("2026-11-27T12:30:00+02:00", 80.0);
    fixed.profile.nutrients.insert(
        "intake_calories".into(),
        FoodNutrient {
            value: 700.0,
            source: NutrientSource::AiReviewed,
        },
    );
    let applied = db
        .apply_mcp_change(
            "save_food_entry",
            McpChange::Food {
                id: Some(saved.ids[0]),
                entry: Box::new(fixed),
            },
            Some("Test AI"),
        )
        .unwrap();
    assert_eq!((applied.kind, applied.action), ("food_entry", "updated"));
    assert_eq!(calories(&db), Some(560.0));
    let created = db
        .apply_mcp_change(
            "save_food_entry",
            McpChange::Food {
                id: None,
                entry: Box::new(bowl("2026-11-27T19:00:00+02:00", 100.0)),
            },
            None,
        )
        .unwrap();
    assert_eq!(calories(&db), Some(1210.0));

    let undo = |id: Option<i64>| db.undo_mcp_write(id.unwrap()).unwrap();
    assert_eq!(undo(created.write_id), UndoOutcome::Undone);
    assert_eq!(calories(&db), Some(560.0));
    assert_eq!(undo(applied.write_id), UndoOutcome::Undone);
    assert_eq!(calories(&db), Some(520.0));
    let entry = db.food_local_entry(saved.ids[0]).unwrap().unwrap();
    assert_eq!(
        entry.input.profile.nutrients["intake_calories"].source,
        NutrientSource::Merchant
    );
}

#[test]
fn an_ai_correction_the_user_edited_afterwards_is_not_rolled_back() {
    let db = Database::in_memory().unwrap();
    let saved = save(&db, &[bowl("2026-11-27T12:30:00+02:00", 80.0)]);
    let change = |percent| bowl("2026-11-27T12:30:00+02:00", percent);
    let applied = db
        .apply_mcp_change(
            "save_food_entry",
            McpChange::Food {
                id: Some(saved.ids[0]),
                entry: Box::new(change(60.0)),
            },
            None,
        )
        .unwrap();
    db.update_food_entry(saved.ids[0], &change(100.0), now())
        .unwrap()
        .unwrap();
    assert_eq!(
        db.undo_mcp_write(applied.write_id.unwrap()).unwrap(),
        UndoOutcome::Stale
    );
    assert_eq!(calories(&db), Some(650.0));
}

/// 最小的无损 WebP（只有头，够认出尺寸），夹着 EXIF 和 XMP。
fn webp(width: u32, height: u32) -> Vec<u8> {
    let chunk = |tag: &[u8; 4], body: &[u8]| {
        let mut out = tag.to_vec();
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(body);
        if body.len() % 2 == 1 {
            out.push(0);
        }
        out
    };
    let mut vp8x = vec![0b0000_1100, 0, 0, 0];
    vp8x.extend_from_slice(&(width - 1).to_le_bytes()[..3]);
    vp8x.extend_from_slice(&(height - 1).to_le_bytes()[..3]);
    let mut vp8l = vec![0x2f];
    vp8l.extend_from_slice(&((width - 1) | (height - 1) << 14).to_le_bytes());
    let body = [
        chunk(b"VP8X", &vp8x),
        chunk(b"EXIF", b"GPSLatitude 1"),
        chunk(b"VP8L", &vp8l),
        chunk(b"XMP ", b"<x:secret/>"),
    ]
    .concat();
    let mut out = b"RIFF".to_vec();
    out.extend_from_slice(&(body.len() as u32 + 4).to_le_bytes());
    out.extend_from_slice(b"WEBP");
    out.extend_from_slice(&body);
    out
}

fn jpeg(width: u16, height: u16) -> Vec<u8> {
    let segment = |marker: u8, body: &[u8]| {
        let mut out = vec![0xff, marker];
        out.extend_from_slice(&(body.len() as u16 + 2).to_be_bytes());
        out.extend_from_slice(body);
        out
    };
    let mut frame = vec![8];
    frame.extend_from_slice(&height.to_be_bytes());
    frame.extend_from_slice(&width.to_be_bytes());
    frame.extend_from_slice(&[1, 1, 0x11, 0]);
    [
        vec![0xff, 0xd8],
        segment(0xe0, b"JFIF\0\x01\x01"),
        segment(0xe1, b"Exif\0\0GPSLatitude"),
        segment(0xe2, b"ICC_PROFILE\0\x01\x01p"),
        segment(0xfe, b"a comment"),
        segment(0xc0, &frame),
        segment(0xda, &[1, 1, 0, 0, 63, 0]),
        vec![1, 2, 0xff, 0, 3, 0xff, 0xd9],
        b"trailing GPSLongitude".to_vec(),
    ]
    .concat()
}

fn contains(bytes: &[u8], text: &[u8]) -> bool {
    bytes.windows(text.len()).any(|window| window == text)
}

#[test]
fn stored_images_carry_no_location_or_other_metadata() {
    let clean = food_photos::clean_image(&webp(1280, 720), PhotoKind::Review).unwrap();
    assert_eq!(
        (clean.width, clean.height, clean.format),
        (1280, 720, "webp")
    );
    for secret in [&b"GPS"[..], b"EXIF", b"XMP ", b"secret"] {
        assert!(!contains(&clean.bytes, secret));
    }
    let riff = u32::from_le_bytes(clean.bytes[4..8].try_into().unwrap()) as usize;
    assert_eq!(riff + 8, clean.bytes.len());
    assert_eq!(clean.bytes[20] & 0b0000_1100, 0, "扩展头不再说自己有元数据");
    // 再洗一遍不变。
    let again = food_photos::clean_image(&clean.bytes, PhotoKind::Review).unwrap();
    assert_eq!(again, clean);

    let clean = food_photos::clean_image(&jpeg(256, 200), PhotoKind::Thumb).unwrap();
    assert_eq!((clean.width, clean.height, clean.format), (256, 200, "jpg"));
    for secret in [&b"GPS"[..], b"Exif", b"comment"] {
        assert!(!contains(&clean.bytes, secret));
    }
    assert!(contains(&clean.bytes, b"ICC_PROFILE"), "色彩描述留着");
    assert!(clean.bytes.ends_with(&[3, 0xff, 0xd9]));
}

#[test]
fn oversized_or_unreadable_images_are_refused() {
    for (bytes, kind) in [
        (webp(1281, 10), PhotoKind::Review),
        (webp(257, 10), PhotoKind::Thumb),
        (b"GIF89a not an image we keep".to_vec(), PhotoKind::Thumb),
        (jpeg(256, 200)[..30].to_vec(), PhotoKind::Thumb),
        (Vec::new(), PhotoKind::Thumb),
    ] {
        assert!(food_photos::clean_image(&bytes, kind).is_err());
    }
}

#[test]
fn both_image_files_leave_with_the_batch() {
    let dir = std::env::temp_dir().join(format!("zeppbridge-food-{}", crate::unique_suffix()));
    std::fs::create_dir_all(&dir).unwrap();
    {
        let db = Database::open_migrated(&dir.join("zepp.db")).unwrap();
        let photo = food_photos::store_photo(&dir, &webp(256, 192), &webp(1280, 960)).unwrap();
        let saved = db
            .save_food_entries(
                &[bowl("2026-11-27T12:30:00+02:00", 80.0)],
                Some(&photo),
                now(),
            )
            .unwrap()
            .unwrap();
        let entry = db.food_local_entry(saved.ids[0]).unwrap().unwrap();
        assert_eq!(entry.photo_id.as_deref(), Some(photo.id.as_str()));
        let (path, info) = db
            .food_photo_file(&photo.id, PhotoKind::Review)
            .unwrap()
            .unwrap();
        assert_eq!(
            (info.width, info.height, info.mime),
            (1280, 960, "image/webp")
        );
        assert!(path.is_file());
        // 「带走我的记录」只带编号和尺寸，不带图片本体。
        let export = db.export_my_records(now()).unwrap();
        assert_eq!(export["tables"]["food_photos"][0]["bytes"], photo.bytes);

        db.undo_import_batch(saved.batch_id, now()).unwrap();
        assert!(!path.exists());
        let left = std::fs::read_dir(dir.join(food_photos::FOOD_PHOTO_DIR)).unwrap();
        assert_eq!(left.count(), 0);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_barcode_filled_in_once_is_remembered_with_the_latest_numbers() {
    let db = Database::in_memory().unwrap();
    let mut first = bowl("2026-11-26T19:00:00+02:00", 100.0);
    first.profile.name = "豆干".into();
    first.profile.barcode = Some("4006381333931".into());
    let mut second = first.clone();
    second.profile.name = "五香豆干".into();
    save(&db, &[first]);
    save(&db, &[second]);
    let known = db.known_food_barcode("4006381333931").unwrap().unwrap();
    assert_eq!(known.name, "五香豆干");
    assert!(!known.nutrients.is_empty());
    assert!(db.known_food_barcode("96385074").unwrap().is_none());
}

#[test]
fn a_product_page_gives_only_what_it_states() {
    use crate::storage::food_products::{parse_product, valid_barcode};
    assert!(valid_barcode("4006381333931"));
    assert!(valid_barcode("036000291452"));
    assert!(valid_barcode("96385074"));
    assert!(!valid_barcode("4006381333932"));
    assert!(!valid_barcode("40063813339"));

    let product = parse_product(
        "4006381333931",
        &json!({"status": 1, "product": {
            "product_name": " Oat drink ", "brands": "Fictional, Other",
            "quantity": "1 L", "product_quantity": "1000", "product_quantity_unit": "ml",
            "nutriments": {"energy-kj_100g": 209.2, "proteins_100g": "1.0", "fat_100g": 140}
        }}),
    )
    .unwrap();
    assert_eq!(product.name.as_deref(), Some("Oat drink"));
    assert_eq!(product.brand.as_deref(), Some("Fictional"));
    assert_eq!(
        (product.unit.as_str(), product.package_amount),
        ("ml", Some(1000.0))
    );
    assert_eq!(product.per_100["intake_calories"], 50.0);
    assert_eq!(product.per_100["intake_protein_g"], 1.0);
    assert_eq!(product.per_100.len(), 2, "填错的和没填的都不出现");
    assert!(parse_product("4006381333931", &json!({"status": 0})).is_none());

    let db = Database::in_memory().unwrap();
    db.cache_food_product(&product, now()).unwrap();
    assert_eq!(
        db.cached_food_product("4006381333931").unwrap(),
        Some(product)
    );
}

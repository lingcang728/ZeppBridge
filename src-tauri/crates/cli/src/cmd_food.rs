//! 饮食：`food list` 列出最近记的，`food photo` 给出某一条的图在哪个文件。
//!
//! 只读、不联网。图给的是本机路径，方便脚本或别的 AI 工具自己打开；命令行不改饮食记录
//! （改动走桌面应用，或者 MCP 的 `save_food_entry`，那条路有账本可撤销）。

use super::*;
use serde_json::{json, Value};
use zeppbridge_core::storage::food_local::{parse_local_key, FOOD_NUTRIENTS};
use zeppbridge_core::storage::food_photos::PhotoKind;
use zeppbridge_core::storage::Database;

const USAGE: &str = "Use: food list [--days <N>] | food photo --id <N>";

/// 退出码、`errorKind`、说明。
type Failure = (u8, &'static str, String);

fn core_error(error: zeppbridge_core::models::ZeppBridgeError) -> Failure {
    let (code, kind) = exit_code_for(&error);
    (code, kind, user_text(&error))
}

pub(super) fn cmd_food(args: &[String]) -> u8 {
    let json = scan_json_flag(args);
    let usage = |message: &str| fail(json, EXIT_USAGE, "usage", message);
    let Some(action) = args.first().map(String::as_str) else {
        return usage(USAGE);
    };
    let flags = match Flags::parse(&args[1..]) {
        Ok(flags) => flags,
        Err(error) => return usage(&error),
    };
    let known: &[&str] = match action {
        "list" => &["days", "json"],
        "photo" => &["id", "json"],
        _ => return usage(USAGE),
    };
    if let Err(error) = flags
        .reject_unknown(known)
        .and_then(|_| flags.reject_duplicates())
        .and_then(|_| flags.validate_values(&["days", "id"]))
    {
        return usage(&error);
    }
    let positive = |name: &str| flags.get(name).and_then(|v| v.trim().parse::<i64>().ok());
    let outcome = if action == "list" {
        let days = match (flags.has("days"), positive("days")) {
            (false, _) => 7,
            (true, Some(days)) if (1..=1825).contains(&days) => days,
            _ => return usage("--days must be between 1 and 1825"),
        };
        open().and_then(|db| list(&db, days))
    } else {
        let Some(id) = positive("id").filter(|id| *id > 0) else {
            return usage("--id must be a positive number (see `food list`)");
        };
        open().and_then(|db| photo(&db, id))
    };
    match outcome {
        Ok((value, human)) => {
            emit(json, value, &human);
            EXIT_OK
        }
        Err((code, kind, message)) => fail(json, code, kind, &message),
    }
}

fn open() -> Result<Database, Failure> {
    open_read_only().map_err(|(code, message)| (code, error_kind_for(code), message))
}

fn not_found(message: String) -> Failure {
    (EXIT_FAILED, "not_found", message)
}

fn list(db: &Database, days: i64) -> Result<(Value, String), Failure> {
    let mut lines = Vec::new();
    let mut rows = Vec::new();
    for entry in db.food_entries(days).map_err(core_error)? {
        let id = entry.entry_key.as_deref().and_then(parse_local_key);
        let photo = match id {
            Some(id) => photo_path(db, id)?,
            None => None,
        };
        lines.push(format!(
            "{}  {}  {}  {}{}",
            entry.date,
            id.map_or_else(|| "zepp".into(), |id| id.to_string()),
            entry.food_name.as_deref().unwrap_or("—"),
            entry
                .nutrients
                .get("intake_calories")
                .map_or_else(|| "— kcal".into(), |kcal| format!("{kcal:.0} kcal")),
            if photo.is_some() { "  [photo]" } else { "" },
        ));
        let mut row = serde_json::to_value(&entry)
            .map_err(|error| core_error(zeppbridge_core::models::ZeppBridgeError::from(error)))?;
        row["id"] = json!(id);
        row["photo"] = json!(photo);
        rows.push(row);
    }
    let units: serde_json::Map<String, Value> = FOOD_NUTRIENTS
        .iter()
        .map(|(name, unit, _)| (name.to_string(), json!(unit)))
        .collect();
    let human = if lines.is_empty() {
        "No meals in that period.".into()
    } else {
        lines.join("\n")
    };
    Ok((
        json!({ "ok": true, "days": days, "entries": rows, "units": units }),
        human,
    ))
}

fn photo(db: &Database, id: i64) -> Result<(Value, String), Failure> {
    if db.food_local_entry(id).map_err(core_error)?.is_none() {
        return Err(not_found(format!("No meal with id {id}")));
    }
    let path = photo_path(db, id)?.ok_or_else(|| not_found(format!("Meal {id} has no photo")))?;
    Ok((json!({ "ok": true, "id": id, "path": path }), path))
}

fn photo_path(db: &Database, id: i64) -> Result<Option<String>, Failure> {
    let Some(photo_id) = db
        .food_local_entry(id)
        .map_err(core_error)?
        .and_then(|entry| entry.photo_id)
    else {
        return Ok(None);
    };
    let file = db
        .food_photo_file(&photo_id, PhotoKind::Review)
        .map_err(core_error)?;
    Ok(file.map(|(path, _)| path.display().to_string()))
}

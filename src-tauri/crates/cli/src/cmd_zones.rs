//! `zones` 子命令：心率区间的模型、实测基准和用户的选择，和桌面应用训练页里的
//! 选择器是同一份（`heart_rate_zone_options` / `set_heart_rate_zone_preference`）。
//! 没有桌面应用的机器（服务器、容器）靠它选模型，`analyze zones` 和 MCP 的
//! `get_heart_rate_zone_weeks` 才有数。不联网；只有 `--set` / `--clear` 写库，
//! 写的是一条偏好，拿 `Metadata` 写锁。

use super::*;
use serde_json::{json, Value};
use zeppbridge_core::insight::analysis::{zones, MAX_DAYS};
use zeppbridge_core::models::{HeartRateZoneOptions, HeartRateZonePreference};

/// 一次 `zones` 调用要做的事。
#[derive(Debug, PartialEq)]
pub(super) enum ZonesAction {
    Show,
    Set {
        model: String,
        max_basis: Option<String>,
        resting_basis: Option<String>,
        threshold_basis: Option<String>,
    },
    Clear,
}

pub(super) fn cmd_zones(args: &[String]) -> u8 {
    let json_mode = scan_json_flag(args);
    let (action, days) = match parse(args) {
        Ok(parsed) => parsed,
        Err(message) => return fail(json_mode, EXIT_USAGE, "usage", &message),
    };
    let result = match &action {
        ZonesAction::Show => match open_read_only() {
            Ok(db) => db.heart_rate_zone_options(days),
            Err((code, message)) => return fail(json_mode, code, error_kind_for(code), &message),
        },
        ZonesAction::Set { .. } | ZonesAction::Clear => {
            let (dir, db) = match open_writable() {
                Ok(opened) => opened,
                Err((code, message)) => {
                    return fail(json_mode, code, error_kind_for(code), &message)
                }
            };
            let preference = match &action {
                ZonesAction::Set {
                    model,
                    max_basis,
                    resting_basis,
                    threshold_basis,
                } => {
                    // 先对着本机的模型和基准校验，再排队等写锁：写进去一条算不出
                    // 区间的偏好，比拒绝更糟。
                    let options = match db.heart_rate_zone_options(days) {
                        Ok(options) => options,
                        Err(error) => {
                            let (code, kind) = exit_code_for(&error);
                            return fail(json_mode, code, kind, &user_text(&error));
                        }
                    };
                    let preference = HeartRateZonePreference {
                        model: Some(model.clone()),
                        max_basis: max_basis.clone(),
                        resting_basis: resting_basis.clone(),
                        threshold_basis: threshold_basis.clone(),
                    };
                    if let Err(message) = check_choice(&options, &preference) {
                        return fail(json_mode, EXIT_USAGE, "usage", &message);
                    }
                    preference
                }
                _ => HeartRateZonePreference::default(),
            };
            let _lock = match write_lock::acquire_with_timeout(
                &dir,
                WritePurpose::Metadata,
                Duration::from_secs(20),
            ) {
                Ok(lock) => lock,
                Err(error) => {
                    let code = write_lock_exit(&error);
                    return fail(json_mode, code, error_kind_for(code), &error.to_string());
                }
            };
            db.set_heart_rate_zone_preference(&preference)
                .and_then(|_| db.heart_rate_zone_options(days))
        }
    };
    match result {
        Ok(options) => {
            let mut value = serde_json::to_value(&options).unwrap_or(Value::Null);
            value["ok"] = json!(true);
            emit(json_mode, value, &human(&options));
            EXIT_OK
        }
        Err(error) => {
            let (code, kind) = exit_code_for(&error);
            fail(json_mode, code, kind, &user_text(&error))
        }
    }
}

/// 参数在开库之前就查完：拼错的命令不该去等写锁，也不该打开库。
pub(super) fn parse(args: &[String]) -> Result<(ZonesAction, i64), String> {
    let flags = Flags::parse(args)?;
    flags.reject_unknown(&[
        "set",
        "max-basis",
        "resting-basis",
        "threshold-basis",
        "clear",
        "days",
        "json",
    ])?;
    flags.reject_duplicates()?;
    flags.validate_values(&[
        "set",
        "max-basis",
        "resting-basis",
        "threshold-basis",
        "days",
    ])?;
    let days = match flags.get("days") {
        Some(text) => text
            .trim()
            .parse::<u32>()
            .ok()
            .filter(|days| (1..=MAX_DAYS).contains(days))
            .ok_or_else(|| format!("--days must be a number from 1 to {MAX_DAYS}"))?,
        None => zones::DEFAULT_DAYS,
    };
    let basis = |name: &str| flags.get(name).map(|id| id.trim().to_string());
    let bases_given = ["max-basis", "resting-basis", "threshold-basis"]
        .iter()
        .any(|name| flags.has(name));
    let action = match (flags.get("set"), flags.has("clear")) {
        (Some(_), true) => return Err("Use either --set or --clear".into()),
        (Some(model), false) => ZonesAction::Set {
            model: model.trim().to_string(),
            max_basis: basis("max-basis"),
            resting_basis: basis("resting-basis"),
            threshold_basis: basis("threshold-basis"),
        },
        (None, true) if bases_given => {
            return Err("--clear takes no basis: it leaves no model chosen".into())
        }
        (None, true) => ZonesAction::Clear,
        (None, false) if bases_given => return Err("A basis goes with --set <model>".into()),
        (None, false) => ZonesAction::Show,
    };
    Ok((action, i64::from(days)))
}

/// 选择要能算出区间：模型认识、本机有它要的基准，每个基准的 id 在本机存在、
/// 种类对得上，不多给模型用不上的基准。
pub(super) fn check_choice(
    options: &HeartRateZoneOptions,
    preference: &HeartRateZonePreference,
) -> Result<(), String> {
    let model_id = preference.model.as_deref().unwrap_or_default();
    let Some(model) = options.models.iter().find(|model| model.id == model_id) else {
        let known: Vec<&str> = options
            .models
            .iter()
            .map(|model| model.id.as_str())
            .collect();
        return Err(format!(
            "Unknown model {model_id}: one of {}",
            known.join(", ")
        ));
    };
    if !model.available {
        return Err(format!(
            "{} needs {}, and this library holds no such basis yet",
            model.id,
            model.requires.join(" and ")
        ));
    }
    let slots = [
        ("max_hr", "max-basis", preference.max_basis.as_deref()),
        (
            "resting_hr",
            "resting-basis",
            preference.resting_basis.as_deref(),
        ),
        (
            "threshold_hr",
            "threshold-basis",
            preference.threshold_basis.as_deref(),
        ),
    ];
    for (kind, flag, chosen) in slots {
        let needed = model.requires.iter().any(|required| required == kind);
        let ids: Vec<&str> = options
            .bases
            .iter()
            .filter(|basis| basis.kind == kind)
            .map(|basis| basis.id.as_str())
            .collect();
        match (needed, chosen) {
            (true, None) => {
                return Err(format!(
                    "{} needs --{flag}: one of {}",
                    model.id,
                    ids.join(", ")
                ))
            }
            (true, Some(id)) if !ids.contains(&id) => {
                return Err(format!(
                    "--{flag} {id} is not a {kind} basis of this library: one of {}",
                    ids.join(", ")
                ))
            }
            (false, Some(_)) => return Err(format!("{} does not use --{flag}", model.id)),
            _ => {}
        }
    }
    Ok(())
}

/// 给人看的那份：选了什么、能选什么、每个基准的数和来源。
fn human(options: &HeartRateZoneOptions) -> String {
    let mut out = String::from("Heart-rate zones\n");
    match &options.report {
        Some(report) => {
            let bases: Vec<String> = report
                .bases
                .iter()
                .map(|basis| format!("{} {} {}", basis.id, basis.value, basis.unit))
                .collect();
            out.push_str(&format!(
                "  Chosen: {} ({})\n",
                report.model,
                bases.join(", ")
            ));
            for zone in &report.zones {
                out.push_str(&format!(
                    "    zone {}  {}-{} bpm\n",
                    zone.zone, zone.min_bpm, zone.max_bpm
                ));
            }
        }
        None => out
            .push_str("  Chosen: none. Choose one: zones --set <model> with the bases it needs\n"),
    }
    out.push_str("Models:\n");
    for model in &options.models {
        out.push_str(&format!(
            "  {:<18} {:<13} needs {}\n",
            model.id,
            if model.available {
                "available"
            } else {
                "not available"
            },
            model.requires.join(", ")
        ));
    }
    out.push_str("Bases:\n");
    if options.bases.is_empty() {
        out.push_str("  none measured yet\n");
    }
    for basis in &options.bases {
        out.push_str(&format!(
            "  {:<18} {:<13} {} {}  {}\n",
            basis.id, basis.kind, basis.value, basis.unit, basis.source
        ));
    }
    out
}

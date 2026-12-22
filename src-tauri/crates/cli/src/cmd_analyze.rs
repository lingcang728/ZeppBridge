//! `analyze` 子命令：力量进步、同路线对比、心率区间周分布、两段时间对比、年龄魔方。
//! 和 MCP 的五个分析型工具读同一份（core 的 `insight::analysis`），只读库、不联网。

use super::*;
use chrono::NaiveDate;
use serde_json::{json, Value};
use zeppbridge_core::decoder::strength::STRENGTH_MUSCLE_GROUPS;
use zeppbridge_core::insight::analysis::body_age::BodyAgeAnswer;
use zeppbridge_core::insight::analysis::strength::{self, StrengthQuery, StrengthReport};
use zeppbridge_core::insight::analysis::{periods, route, zones, DayRange, MAX_DAYS};
use zeppbridge_core::storage::metric_prefs::apply_exclusions;

const USAGE: &str =
    "Use: analyze strength | analyze route | analyze zones | analyze compare | analyze age";

pub(super) enum Analysis {
    Strength(StrengthQuery),
    Route(Option<String>, DayRange, usize),
    Zones(DayRange),
    Compare(DayRange, DayRange),
    Age,
}

pub(super) fn cmd_analyze(args: &[String]) -> u8 {
    let json_mode = scan_json_flag(args);
    let analysis = match parse(args, Local::now().date_naive()) {
        Ok(analysis) => analysis,
        Err(message) => return fail(json_mode, EXIT_USAGE, "usage", &message),
    };
    let db = match open_read_only() {
        Ok(db) => db,
        Err((code, message)) => return fail(json_mode, code, error_kind_for(code), &message),
    };
    match run(&db, &analysis) {
        Ok((mut value, human)) => {
            // 用户关掉「参与分析」的指标：和 MCP 一样从返回里去掉并写明。
            if let Ok(excluded) = db.excluded_metrics() {
                apply_exclusions(&mut value, &excluded);
            }
            value["ok"] = json!(true);
            emit(json_mode, value, &human);
            EXIT_OK
        }
        Err(error) => {
            let (code, kind) = exit_code_for(&error);
            fail(json_mode, code, kind, &user_text(&error))
        }
    }
}

pub(super) fn parse(args: &[String], today: NaiveDate) -> Result<Analysis, String> {
    let action = args.first().map(String::as_str).ok_or(USAGE)?;
    let known: &[&str] = match action {
        "strength" => &["action", "muscle", "days", "limit", "json"],
        "route" => &["workout", "days", "limit", "json"],
        "zones" => &["days", "json"],
        "compare" => &["days", "from", "to", "with-from", "with-to", "json"],
        "age" => &["json"],
        _ => return Err(USAGE.into()),
    };
    let flags = Flags::parse(&args[1..])?;
    flags.reject_unknown(known)?;
    flags.reject_duplicates()?;
    flags.validate_values(&[
        "action",
        "muscle",
        "days",
        "limit",
        "workout",
        "from",
        "to",
        "with-from",
        "with-to",
    ])?;
    let days = |default: u32| number(&flags, "days", MAX_DAYS).map(|days| days.unwrap_or(default));
    match action {
        "strength" => {
            let muscle_group = flags.get("muscle").map(str::to_string);
            if let Some(group) = &muscle_group {
                if !STRENGTH_MUSCLE_GROUPS.contains(&group.as_str()) {
                    return Err(format!(
                        "--muscle must be one of: {}",
                        STRENGTH_MUSCLE_GROUPS.join(", ")
                    ));
                }
            }
            let action_code = flags
                .get("action")
                .map(|code| code.trim().parse::<i32>())
                .transpose()
                .map_err(|_| "--action must be a Zepp action code (a number)")?;
            Ok(Analysis::Strength(StrengthQuery {
                action_code,
                muscle_group,
                days: days(strength::DEFAULT_DAYS)?,
                limit: number(&flags, "limit", strength::MAX_EXERCISES as u32)?
                    .map(|limit| limit as usize),
            }))
        }
        "route" => Ok(Analysis::Route(
            flags.get("workout").map(str::to_string),
            DayRange::ending(today, days(route::DEFAULT_DAYS)?),
            number(&flags, "limit", route::MAX_LIMIT as u32)?
                .map_or(route::DEFAULT_LIMIT, |limit| limit as usize),
        )),
        "zones" => Ok(Analysis::Zones(DayRange::ending(
            today,
            days(zones::DEFAULT_DAYS)?,
        ))),
        "age" => Ok(Analysis::Age),
        _ => {
            let a = range(&flags, "from", "to")?;
            let b = range(&flags, "with-from", "with-to")?;
            if a.is_none() && b.is_some() {
                return Err("--with-from / --with-to also need --from and --to".into());
            }
            if a.is_some() && flags.has("days") {
                return Err("Use either --days or --from/--to".into());
            }
            periods::resolve_ranges(a, b, days(periods::DEFAULT_DAYS)?, today)
                .map(|(a, b)| Analysis::Compare(a, b))
                .map_err(|problem| match problem {
                    periods::RangeProblem::Invalid => {
                        "A period must not end before it starts, or end in the future".to_string()
                    }
                    periods::RangeProblem::TooLong => {
                        format!("A period can be at most {MAX_DAYS} days long")
                    }
                    periods::RangeProblem::Overlap => "The two periods overlap".to_string(),
                })
        }
    }
}

fn number(flags: &Flags, name: &str, max: u32) -> Result<Option<u32>, String> {
    flags
        .get(name)
        .map(|text| {
            text.trim()
                .parse::<u32>()
                .ok()
                .filter(|value| (1..=max).contains(value))
                .ok_or_else(|| format!("--{name} must be a number from 1 to {max}"))
        })
        .transpose()
}

fn range(flags: &Flags, start: &str, end: &str) -> Result<Option<DayRange>, String> {
    let day = |name: &str| {
        flags
            .get(name)
            .map(|text| {
                NaiveDate::parse_from_str(text.trim(), "%Y-%m-%d")
                    .map_err(|_| format!("--{name} must be YYYY-MM-DD"))
            })
            .transpose()
    };
    match (day(start)?, day(end)?) {
        (None, None) => Ok(None),
        (Some(start), Some(end)) => Ok(Some(DayRange { start, end })),
        _ => Err(format!("--{start} and --{end} go together")),
    }
}

/// 这个 crate 不直接依赖 serde，写成宏免得要命名 Serialize。
macro_rules! to_json {
    ($report:expr) => {
        serde_json::to_value($report)
            .map_err(|error| ZeppBridgeError::ParseError(error.to_string()))
    };
}

/// 枚举在 JSON 里的名字。
macro_rules! json_name {
    ($value:expr) => {
        serde_json::to_value($value)
            .ok()
            .and_then(|value| value.as_str().map(str::to_string))
            .unwrap_or_default()
    };
}

type Output = Result<(Value, String), ZeppBridgeError>;

fn run(db: &Database, analysis: &Analysis) -> Output {
    match analysis {
        Analysis::Strength(query) => {
            let report = db.strength_report(query, Local::now().date_naive())?;
            let human = strength_text(&report);
            Ok((to_json!(&report)?, human))
        }
        Analysis::Route(workout, window, limit) => {
            let report = db.route_comparison(workout.as_deref(), *window, *limit)?;
            let mut lines = Vec::new();
            if let Some(reason) = report.reason {
                lines.push(format!("Nothing to compare: {reason}"));
            }
            lines.extend(report.anchor.iter().chain(&report.attempts).map(|one| {
                format!(
                    "{}  {}  {:.2} km  {}  {} s/km  {} bpm",
                    one.date,
                    one.workout_id,
                    one.distance_m.unwrap_or(0.0) / 1000.0,
                    clock(one.duration_s),
                    value(one.pace_s_per_km),
                    value(one.avg_hr),
                )
            }));
            Ok((to_json!(&report)?, lines.join("\n")))
        }
        Analysis::Zones(window) => {
            let report = db.heart_rate_zone_week_report(*window)?;
            let mut lines = Vec::new();
            if let Some(reason) = report.reason {
                lines.push(format!("No zone distribution: {reason}"));
            }
            for week in &report.weeks {
                let zones = match &week.zone_seconds {
                    Some(seconds) => seconds
                        .iter()
                        .map(|s| clock(*s))
                        .collect::<Vec<_>>()
                        .join("  "),
                    None => "-".into(),
                };
                lines.push(format!(
                    "{}  {}  (heart rate in {} of {} workouts)",
                    week.week_start, zones, week.workouts_with_heart_rate, week.workouts
                ));
            }
            Ok((to_json!(&report)?, lines.join("\n")))
        }
        Analysis::Compare(a, b) => {
            let report = db.compare_periods(*a, *b)?;
            let mut lines = vec![format!(
                "A {}..{}   B {}..{}",
                report.a.start_date, report.a.end_date, report.b.start_date, report.b.end_date
            )];
            lines.extend(report.metrics.iter().map(|m| {
                format!(
                    "{} ({}): A {} [{}/{}]  B {} [{}/{}]  {}",
                    m.metric,
                    m.unit,
                    value(m.a.value),
                    m.a.coverage.have,
                    m.a.coverage.total,
                    value(m.b.value),
                    m.b.coverage.have,
                    m.b.coverage.total,
                    match (m.change, m.reason) {
                        (Some(change), _) => format!("{change:+}"),
                        (None, reason) => reason.unwrap_or("-").to_string(),
                    }
                )
            }));
            Ok((to_json!(&report)?, lines.join("\n")))
        }
        Analysis::Age => {
            let answer = db.body_age_answer(Local::now().date_naive())?;
            let human = age_text(&answer);
            Ok((to_json!(&answer)?, human))
        }
    }
}

fn age_text(answer: &BodyAgeAnswer) -> String {
    let report = &answer.report;
    let signed = |years: Option<f64>| years.map_or("-".to_string(), |years| format!("{years:+.1}"));
    let mut lines = vec![match (report.estimated_age, report.actual_age, report.range) {
        (Some(age), Some(actual), Some((low, high))) => format!(
            "Age Cube {age:.0} (actual {actual:.0}, range {low:.0}-{high:.0}, data {:.0}% complete)",
            report.completeness * 100.0
        ),
        _ => format!("No estimate: {}", json_name!(&report.status)),
    }];
    lines.extend(report.factors.iter().map(|face| {
        format!(
            "{}: {} years, {} days, {}",
            json_name!(&face.factor),
            signed(face.years),
            face.days_used,
            json_name!(&face.status)
        )
    }));
    if let Some(test) = &answer.blood_test {
        lines.push(format!(
            "Blood-test age (PhenoAge, {}): {}",
            test.drawn_on,
            test.blood_age
                .map_or("-".to_string(), |age| format!("{age:.0}"))
        ));
    }
    lines.join("\n")
}

fn strength_text(report: &StrengthReport) -> String {
    let coverage = &report.coverage;
    let mut lines = vec![format!(
        "{} strength sessions, {} with set records",
        coverage.sessions, coverage.sessions_with_sets
    )];
    for exercise in &report.exercises {
        let name = exercise
            .alias
            .as_deref()
            .or(exercise.exercise_name.as_deref())
            .or(exercise.exercise_key.as_deref())
            .unwrap_or("action");
        let best = exercise
            .records
            .max_weight
            .as_ref()
            .map_or("-".to_string(), |r| format!("{} kg ({})", r.value, r.date));
        lines.push(format!(
            "{name} #{}: {} sessions, best {best}",
            exercise.action_code,
            exercise.sessions.len()
        ));
    }
    lines.join("\n")
}

fn value(value: Option<f64>) -> String {
    value.map_or("-".into(), |value| value.to_string())
}

fn clock(seconds: i64) -> String {
    format!(
        "{}:{:02}:{:02}",
        seconds / 3600,
        seconds % 3600 / 60,
        seconds % 60
    )
}

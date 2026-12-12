//! 长范围的汇总（见 `export/condense.rs`）：粒度与原因、按段的指标 / 睡眠 / 运动 / 饮食 / 计划对照。

use super::*;

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// 每个类别里的每一段。
fn periods(document: &Value) -> Vec<&Value> {
    list(document, "context")
        .iter()
        .flat_map(|section| list(section, "periods"))
        .collect()
}

/// 嵌套的行（每段里的每个指标 / 每种运动）摊平：前面补上段名和起止。
fn flat(period: &Value, row: &Value) -> Value {
    let mut object = Map::new();
    for key in ["period", "start_date", "end_date"] {
        object.insert(
            key.to_string(),
            period.get(key).cloned().unwrap_or(Value::Null),
        );
    }
    for (key, value) in row.as_object().into_iter().flatten() {
        object.insert(key.clone(), value.clone());
    }
    Value::Object(object)
}

fn flatten(periods: &[&Value], key: &str) -> Vec<Value> {
    periods
        .iter()
        .flat_map(|period| list(period, key).iter().map(|row| flat(period, row)))
        .collect()
}

const LEAD: [&str; 8] = [
    "period",
    "start_date",
    "end_date",
    "metric",
    "nutrient",
    "unit",
    "workout_type",
    "count",
];

fn table(out: &mut String, title: &str, rows: &[Value], units_hint: &[(&str, &str)]) {
    if rows.is_empty() {
        return;
    }
    let _ = writeln!(out, "## {title}\n");
    object_table(out, rows, &LEAD, units_hint);
}

pub(super) fn render_reason(out: &mut String, document: &Value) {
    let rows = list(document, "aggregation");
    if rows.is_empty() {
        return;
    }
    out.push_str("### Aggregation\n\n");
    let body = rows
        .iter()
        .map(|row| {
            let detailed: Vec<String> = list(row, "detailed_ranges")
                .iter()
                .map(|range| {
                    format!(
                        "{}..{}",
                        cell_opt(range.get("start_date")),
                        cell_opt(range.get("end_date"))
                    )
                })
                .collect();
            vec![
                cell_opt(row.get("category")),
                cell_opt(row.get("granularity")),
                cell_opt(row.get("window_days")),
                detailed.join(";"),
                cell_opt(row.get("reason")),
            ]
        })
        .collect();
    csv_block(
        out,
        &[
            "category",
            "granularity",
            "window_days",
            "detailed_ranges",
            "reason",
        ]
        .map(String::from),
        body,
    );
}

pub(super) fn render(out: &mut String, document: &Value) {
    let periods = periods(document);
    table(
        out,
        "Metrics by period",
        &flatten(&periods, "metrics"),
        &[("days", "count")],
    );
    let sleeps: Vec<Value> = periods
        .iter()
        .filter_map(|period| Some(flat(period, period.get("sleep")?)))
        .collect();
    table(
        out,
        "Sleep by period",
        &sleeps,
        &[
            ("duration_minutes_mean", "min"),
            ("deep_minutes_mean", "min"),
            ("light_minutes_mean", "min"),
            ("rem_minutes_mean", "min"),
            ("awake_minutes_mean", "min"),
            ("wake_count_mean", "count"),
            ("sleep_avg_hr_mean", "bpm"),
            ("sleep_hr_minutes_mean", "min"),
        ],
    );
    table(
        out,
        "Workouts by period",
        &flatten(&periods, "workouts"),
        &[
            ("distance_meters_total", "m"),
            ("moving_seconds_total", "s"),
            ("calories_total", "kcal"),
            ("training_load_total", "load"),
            ("avg_hr_mean", "bpm"),
            ("max_hr_max", "bpm"),
        ],
    );
}

pub(super) fn render_food(out: &mut String, document: &Value) {
    let periods: Vec<&Value> = list(document, "food_periods").iter().collect();
    table(
        out,
        "Food by period (daily totals)",
        &flatten(&periods, "daily_nutrients"),
        &[("days", "count")],
    );
}

pub(super) fn render_adherence(out: &mut String, document: &Value) {
    let rows: Vec<Value> = list(document, "plan_adherence_periods")
        .iter()
        .map(|period| flat(period, period.get("verdicts").unwrap_or(&Value::Null)))
        .collect();
    table(out, "Plan vs actual by period (days)", &rows, &[]);
}

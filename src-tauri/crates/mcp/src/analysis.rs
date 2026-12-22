//! 五个分析型工具：力量进步、同路线对比、心率区间周分布、两段时间对比、身体年龄。
//!
//! 算法全在 core 的 `insight::analysis`，这里只认参数。都是跨日聚合，任务授权的日期窗裁不出
//! 诚实的子集（少几场就成了另一条曲线、另一个纪录），所以 task 范围整体拒绝。

use super::*;
use zeppbridge_core::decoder::strength::STRENGTH_MUSCLE_GROUPS;
use zeppbridge_core::insight::analysis::strength::{self, StrengthQuery};
use zeppbridge_core::insight::analysis::{periods, route, zones, DayRange, MAX_DAYS};
use zeppbridge_core::models::ZeppBridgeError;

pub(super) const ANALYSIS_TOOLS: [&str; 5] = [
    "get_strength_progress",
    "get_route_comparison",
    "get_heart_rate_zone_weeks",
    "get_period_comparison",
    "get_body_age",
];

macro_rules! payload {
    ($report:expr) => {{
        let mut value = serde_json::to_value($report)
            .map_err(|error| CallFailure::plain(format!("序列化失败：{error}")))?;
        value["missingValues"] = json!(contract::MISSING_VALUE_CONVENTION);
        value["time"] = json!(contract::TIME_CONVENTION);
        Ok(value)
    }};
}

fn db_failure(error: ZeppBridgeError) -> CallFailure {
    CallFailure::coded(error.code(), error.user_message())
}

fn today() -> NaiveDate {
    Local::now().date_naive()
}

fn days(args: &Value, default: u32) -> u32 {
    args.get("days")
        .and_then(Value::as_u64)
        .map_or(default, |days| days.clamp(1, u64::from(MAX_DAYS)) as u32)
}

/// 参数在开库之前就能判的错（`build_request` 用）。
pub(super) fn check_args(name: &str, args: &Value) -> Result<(), String> {
    match name {
        "get_strength_progress" => strength_query(args).map(|_| ()),
        "get_period_comparison" => period_ranges(args).map(|_| ()),
        _ => Ok(()),
    }
}

pub(super) fn run_analysis(db: &Database, name: &str, args: &Value) -> Result<Value, CallFailure> {
    match name {
        "get_strength_progress" => {
            let query = strength_query(args).map_err(CallFailure::plain)?;
            payload!(db.strength_report(&query, today()).map_err(db_failure)?)
        }
        "get_route_comparison" => {
            let window = DayRange::ending(today(), days(args, route::DEFAULT_DAYS));
            let workout_id = args.get("workoutId").and_then(Value::as_str);
            let (limit, _) = page_args(args, route::DEFAULT_LIMIT as u64, route::MAX_LIMIT as u64);
            payload!(db
                .route_comparison(workout_id, window, limit)
                .map_err(db_failure)?)
        }
        "get_heart_rate_zone_weeks" => {
            let window = DayRange::ending(today(), days(args, zones::DEFAULT_DAYS));
            payload!(db.heart_rate_zone_week_report(window).map_err(db_failure)?)
        }
        "get_body_age" => payload!(db.body_age_answer(today()).map_err(db_failure)?),
        _ => {
            let (a, b) = period_ranges(args).map_err(CallFailure::plain)?;
            payload!(db.compare_periods(a, b).map_err(db_failure)?)
        }
    }
}

fn strength_query(args: &Value) -> Result<StrengthQuery, String> {
    let muscle_group = match args.get("muscleGroup") {
        None | Some(Value::Null) => None,
        Some(Value::String(group)) if STRENGTH_MUSCLE_GROUPS.contains(&group.as_str()) => {
            Some(group.clone())
        }
        Some(_) => {
            return Err(format!(
                "muscleGroup 只能是 {}",
                STRENGTH_MUSCLE_GROUPS.join("、")
            ))
        }
    };
    let action_code = match args.get("actionCode") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_i64()
                .and_then(|code| i32::try_from(code).ok())
                .ok_or("actionCode 要是 Zepp 动作编号（整数）")?,
        ),
    };
    let limit = args
        .get("limit")
        .and_then(Value::as_u64)
        .map(|limit| limit.min(strength::MAX_EXERCISES as u64) as usize);
    Ok(StrengthQuery {
        action_code,
        muscle_group,
        days: days(args, strength::DEFAULT_DAYS),
        limit,
    })
}

fn period_ranges(args: &Value) -> Result<(DayRange, DayRange), String> {
    let pair = |start: &str, end: &str| -> Result<Option<DayRange>, String> {
        match (day_arg(args, start)?, day_arg(args, end)?) {
            (None, None) => Ok(None),
            (Some(start), Some(end)) => Ok(Some(DayRange { start, end })),
            _ => Err(format!("{start} 和 {end} 要一起给")),
        }
    };
    let a = pair("startDate", "endDate")?;
    let b = pair("compareStartDate", "compareEndDate")?;
    if a.is_none() && b.is_some() {
        return Err("给了 compareStartDate 就要同时给 startDate 和 endDate".into());
    }
    periods::resolve_ranges(a, b, days(args, periods::DEFAULT_DAYS), today()).map_err(|problem| {
        match problem {
            periods::RangeProblem::Invalid => {
                "开始不能晚于结束，结束不能晚于今天，日期写成 YYYY-MM-DD".to_string()
            }
            periods::RangeProblem::TooLong => format!("一段最多 {MAX_DAYS} 天"),
            periods::RangeProblem::Overlap => "两段时间不能重叠".to_string(),
        }
    })
}

fn day_arg(args: &Value, field: &str) -> Result<Option<NaiveDate>, String> {
    match args.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_str()
            .and_then(|text| NaiveDate::parse_from_str(text, "%Y-%m-%d").ok())
            .map(Some)
            .ok_or_else(|| format!("{field} 要写成 YYYY-MM-DD")),
    }
}

/// 说明和参数。每个工具的返回里都有 `metrics`：每项的来源、单位、时间窗、覆盖。
pub(super) fn analysis_tool_definitions() -> Vec<Value> {
    let missing = contract::MISSING_VALUE_CONVENTION;
    let days = |default: u32, what: &str| {
        json!({
            "type": "integer", "minimum": 1, "maximum": MAX_DAYS, "default": default,
            "description": format!("{what}，含今天。{MAX_DAYS} 就是全部。")
        })
    };
    let day = |what: &str| json!({ "type": "string", "format": "date", "description": what });
    vec![
        json!({
            "name": "get_strength_progress",
            "description": format!(
                "力量训练进步：每个动作每一场的最高重量、每个重量下的次数、单组与单场容量、估算 1RM，个人纪录（newRecords 是这一场\
                 刷新了什么，和之前的全部历史比），每周各肌群的组数与容量（只算主练；secondarySets 是当辅助的组数，只说明参与度），\
                 以及另列的手表训练负荷。用户起的本地名、归并和肌群修正已经套上，Zepp 原始编号在 sourceCodes。重量一律 kg。\
                 估算 1RM 只在 oneRepMaxMaxReps 次以内的组上算，公式在 oneRepMaxFormula，是估算不是实测。没有逐组记录的场次列在\
                 coverage.missing，没算进任何曲线和纪录；没录重量的组只算组数。metrics 写明每项的来源、单位、时间窗和覆盖。{missing}"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "actionCode": { "type": "integer", "description": "只看这个动作（返回里的 actionCode 或 sourceCodes）。" },
                    "muscleGroup": { "type": "string", "enum": STRENGTH_MUSCLE_GROUPS, "description": "只看练到这个肌群的动作（主练或辅助）。" },
                    "days": days(strength::DEFAULT_DAYS, "往回多少天"),
                    "limit": {
                        "type": "integer", "minimum": 1, "maximum": strength::MAX_EXERCISES, "default": strength::DEFAULT_EXERCISES,
                        "description": "最多给几个动作，练得多的在前；totalExercises 是一共几个。"
                    }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "get_route_comparison",
            "description": format!(
                "同一条路线的历次对比（跑、骑、走 / 徒步）：锚点那次和其他几次的用时、距离、配速 s/km、平均心率、训练负荷，\
                 以及锚点、上一次、其余几次的中位数与范围。同一条路线的规则在 rule：起终点、距离、轨迹都要对得上；\
                 differentTrack 是起终点一样但走了另一条路的次数，没算进来。比不成时 reason 写明原因。\
                 不返回坐标。天气、路况、当天状态不在数据里，不要当成已知。{missing}"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "workoutId": { "type": "string", "description": "拿哪一次当锚点；不给就挑最近一条走过至少三次的路线。" },
                    "days": days(route::DEFAULT_DAYS, "在最近多少天里找"),
                    "limit": { "type": "integer", "minimum": 1, "maximum": route::MAX_LIMIT, "default": route::DEFAULT_LIMIT }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "get_heart_rate_zone_weeks",
            "description": format!(
                "每周运动时在五个心率区间里各待了多少秒（一个逐点心率算一秒）。区间只用用户自己在 ZeppBridge 里选的模型和基准，\
                 没选时 reason 是 zone_model_not_chosen：请用户去训练页选，不要自己用 220−年龄之类的公式代替。\
                 每周写明练了几次、其中几次有逐点心率；没有的那几次不在秒数里。{missing}"
            ),
            "inputSchema": {
                "type": "object",
                "properties": { "days": days(zones::DEFAULT_DAYS, "往回多少天") },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "get_period_comparison",
            "description": format!(
                "两段时间对比：a 是要看的那段，b 是拿来比的那段。运动的次数、时长、距离、训练负荷是合计（aggregation=sum，\
                 change 按每周比）；睡眠、恢复、活动是有数据的那几天的平均，缺的天不当 0。每项两边都给来源、时间窗和覆盖\
                 （have / total 天或次）；有一边没数据、覆盖不到 minCoverage、或者超出本机库的范围，就不给 change 并在 reason 写明。\
                 差异不等于因果，别下原因的结论。都不给参数就是到昨天为止的 28 天和它前面的 28 天。{missing}"
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "days": {
                        "type": "integer", "minimum": 1, "maximum": MAX_DAYS, "default": periods::DEFAULT_DAYS,
                        "description": "没给日期时两段各多少天。"
                    },
                    "startDate": day("a 的第一天（本地日）。"),
                    "endDate": day("a 的最后一天，含。"),
                    "compareStartDate": day("b 的第一天；不给就是紧挨在 a 前面、同样长的一段。"),
                    "compareEndDate": day("b 的最后一天，含。")
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "get_body_age",
            "description": format!(
                "身体年龄（Body Age）：按公开的人群研究，把用户的习惯换算成对应的年龄。六项是睡眠、步数、有氧、力量、最大摄氧量、\
                 静息心率，factors[].years 正数让年龄变大、负数变小，六项相加就是 differenceYears。range 只含研究本身的不确定度，\
                 completeness 是数据完整度（0–1）。status 不是 ready 就没有总数：needs_profile 要用户在应用里填出生年月和性别，\
                 not_enough_data 看每面的 status 和 daysNeeded。bloodTest 是另一种方法（PhenoAge，按血检算），和上面分开看，\
                 不要相加或取平均。这是人群统计的换算，不是诊断，也不是寿命预测；不要据此给医疗建议。{missing}"
            ),
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
    ]
}

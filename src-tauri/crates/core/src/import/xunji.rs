//! 训记（xunjiapp.cn，力量训练记录 App）的训练记录，经它的 Open API 拉进本地。
//!
//! 和别的导入一样**只进本机**：不进 Zepp 同步、不回写云端和手表，一次拉取一批、可整批撤销。
//!
//! 接口事实（训记 App 内申请 Key 时附的《训记训练数据 Open API Skill》；公开实现可对照 MIT 许可的
//! `ihgoo/xunji-export`）：
//! - `POST https://trains.xunjiapp.cn/api_trains_for_llm_v2`，请求体
//!   `{"schema_version":"train_open_api_v2","datestr":"YYYY-MM-DD","include_full_data":true}`，
//!   鉴权 `Authorization: Bearer <key>`；成功时数据在 `res`（不看 `success`）。
//! - 限频按日期隔离：不同日期可以并发，同一日期 15–30 秒一次；超了回
//!   `too frequent, retry after Ns`（或 `retry_after_ms`），等一会再试。
//! - `res.trains[]`：`title`、`start` / `end`（毫秒）、`note`（`calorie:291` 这类字符串、JSON 串或对象）、
//!   `movements[]`：`name`（中文动作名）、`cardio`、`sets[]`：`weight`、`reps`、`unit`、`done`、
//!   `setType`（`"热"` = 热身组）、`selfWeight`、`time`（秒）。`weight` / `reps` 可能为 null。
//!   超级组的子项在 `items[].set`；递减组的后续几降可能单独放在 `dropSets[]`（每项和一组同形，
//!   没写单位时沿用这一组的单位）。
//!
//! 不编数据：热身组和没做完的组不算进组数和容量；有氧动作（`cardio`）没有组，不硬塞成力量组；
//! 缺开始 / 结束时间的训练读不出是哪一次，记进 `unreadable`。

pub(crate) mod catalog;

use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use serde_json::{json, Value};
use std::time::Duration;

use super::{ParsedActivity, ParsedFile};
use crate::decoder::DecodedWorkout;
use crate::models::StrengthSetRow;

/// 读训练的接口。
pub const TRAINS_URL: &str = "https://trains.xunjiapp.cn/api_trains_for_llm_v2";
/// 凭据库里训记 Key 的账号名。
pub const KEY_ACCOUNT: &str = "import:xunji";
/// 一次最多往回拉这么多天。
pub const MAX_DAYS: u32 = 366;
/// 同时在拉的日期数。接口按日期隔离限频，但没必要压满它，也别让本机一直满载。
pub const CONCURRENCY: usize = 6;
/// 磅 → 千克，精确值。
const KG_PER_LB: f64 = 0.453_592_37;

/// 训记动作的编号：中文名稳定地散列成负数，同一个动作在不同训练里落在同一个编号上
/// （力量进步按编号归并），又不会和 Zepp 的动作编号（0 = 未选、正数 = 动作库 / 固件编号、
/// -1 = 读不出）撞上。
pub fn action_code_for(name: &str) -> i32 {
    // FNV-1a，32 位。
    let mut hash: u32 = 0x811c_9dc5;
    for byte in name.trim().as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    -2 - (hash % 1_000_000_000) as i32
}

fn number(value: Option<&Value>) -> Option<f64> {
    match value? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
    .filter(|v: &f64| v.is_finite())
}

fn millis(value: Option<&Value>) -> Option<DateTime<Utc>> {
    let ms = number(value)?;
    if ms <= 0.0 {
        return None;
    }
    Utc.timestamp_millis_opt(ms as i64).single()
}

/// `note` 里的千卡：`calorie:291`（字符串、JSON 串或对象里都可能有）。
fn calories_of(note: Option<&Value>) -> Option<i32> {
    let text = match note? {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let lower = text.to_lowercase();
    let at = lower.find("calorie")?;
    let rest = &text[at + "calorie".len()..];
    let digits: String = rest
        .trim_start_matches(|c: char| c == '"' || c == ':' || c == '：' || c.is_whitespace())
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    digits
        .parse::<f64>()
        .ok()
        .filter(|kcal| *kcal > 0.0 && *kcal < 10_000.0)
        .map(|kcal| kcal.round() as i32)
}

fn is_lb(unit: Option<&Value>) -> bool {
    matches!(
        unit.and_then(Value::as_str)
            .map(|u| u.trim().to_lowercase())
            .as_deref(),
        Some("lb" | "lbs" | "磅")
    )
}

fn skipped(set: &Value) -> bool {
    set.get("setType").and_then(Value::as_str) == Some("热")
        || set.get("done").and_then(Value::as_bool) == Some(false)
        || set.get("cardio").and_then(Value::as_bool) == Some(true)
}

fn push_set(sets: &mut Vec<StrengthSetRow>, name: &str, set: &Value) {
    push_set_with_unit(sets, name, set, None);
}

/// 一组（`unit` 是外层那组的单位，递减组的子项没写单位时用它）。
fn push_set_with_unit(
    sets: &mut Vec<StrengthSetRow>,
    name: &str,
    set: &Value,
    parent_unit: Option<&Value>,
) {
    let name = name.trim();
    if name.is_empty() || skipped(set) {
        return;
    }
    let reps = number(set.get("reps"))
        .filter(|r| *r >= 0.0)
        .map_or(0, |r| r.round() as i32);
    let bodyweight = set.get("selfWeight").and_then(Value::as_bool) == Some(true);
    let weight = number(set.get("weight")).filter(|w| *w > 0.0 && !bodyweight);
    let lb = is_lb(set.get("unit").or(parent_unit));
    let duration_ms = number(set.get("time"))
        .filter(|s| *s > 0.0)
        .map(|s| (s * 1000.0).round() as i64)
        .filter(|ms| *ms > 0);
    if reps == 0 && weight.is_none() && duration_ms.is_none() {
        return;
    }
    let mut row = StrengthSetRow {
        set_index: sets.len() as i32 + 1,
        action_code: action_code_for(name),
        exercise_key: None,
        muscle_group: None,
        reps,
        weight_value: weight,
        weight_unit: if lb { "lb" } else { "kg" }.to_string(),
        weight_kg: weight.map(|w| if lb { w * KG_PER_LB } else { w }),
        duration_ms,
        avg_hr: None,
        calories_kcal: None,
        exercise_name: Some(name.to_string()),
        secondary_muscle_groups: Vec::new(),
        bodyweight: bodyweight.then_some(true),
    };
    catalog::enrich(&mut row);
    sets.push(row);
}

/// 一组加上它的递减子组（`dropSets[]`）。子组可能直接是一组，也可能包在 `set` 里。
fn push_set_and_drops(sets: &mut Vec<StrengthSetRow>, name: &str, set: &Value) {
    push_set(sets, name, set);
    for drop in set
        .get("dropSets")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let part = drop.get("set").unwrap_or(drop);
        push_set_with_unit(sets, name, part, set.get("unit"));
    }
}

/// 一次训练 → 一次运动。读不出开始 / 结束时间就是 `None`。
fn activity_from_train(train: &Value) -> Option<ParsedActivity> {
    let start_time = millis(train.get("start"))?;
    let end_time = millis(train.get("end"))?;
    if end_time <= start_time {
        return None;
    }
    let mut sets: Vec<StrengthSetRow> = Vec::new();
    let mut lifted = false;
    for movement in train
        .get("movements")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if movement.get("cardio").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let name = movement
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        lifted |= !name.is_empty();
        for set in movement
            .get("sets")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if skipped(set) {
                continue;
            }
            // 超级组和递减组的实际负重在子项。只记子项，避免容器的合计又算一次。
            if let Some(items) = set
                .get("items")
                .and_then(Value::as_array)
                .filter(|items| !items.is_empty())
            {
                for item in items.iter().filter(|item| !skipped(item)) {
                    if let Some(part) = item.get("set") {
                        let label = item
                            .get("name")
                            .and_then(Value::as_str)
                            .filter(|label| !label.trim().is_empty())
                            .unwrap_or(name);
                        push_set_and_drops(&mut sets, label, part);
                    }
                }
            } else {
                push_set_and_drops(&mut sets, name, set);
            }
        }
    }
    lifted |= !sets.is_empty();
    let title = train
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty());
    Some(ParsedActivity {
        // 只有有氧动作的一次训练不硬算成力量。
        sport: if lifted { "strength" } else { "activity" }.to_string(),
        start_time,
        end_time,
        distance_m: None,
        moving_seconds: None,
        calories: calories_of(train.get("note")),
        avg_hr: None,
        max_hr: None,
        elevation_gain_m: None,
        decoded: Some(DecodedWorkout {
            track_id: start_time.timestamp(),
            source: Some("xunji".into()),
            start_time,
            end_time,
            strength_sets: sets,
            ..DecodedWorkout::default()
        }),
        name: Some(title.unwrap_or("训记").to_string()),
    })
}

/// 一天的接口返回（`res` 那一层）→ 这一天的运动。
pub fn parse_day(res: &Value) -> ParsedFile {
    let mut parsed = ParsedFile::default();
    for train in res
        .get("trains")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        match activity_from_train(train) {
            Some(activity) => parsed.activities.push(activity),
            None => parsed.unreadable += 1,
        }
    }
    parsed
}

/// 认一下用户贴进来的 Key：去掉首尾空白和误带的 `Bearer `；空的、带空白的、太长的不收。
pub fn clean_key(text: &str) -> Option<String> {
    let text = text.trim();
    let text = text
        .strip_prefix("Bearer ")
        .or_else(|| text.strip_prefix("bearer "))
        .unwrap_or(text)
        .trim();
    (!text.is_empty() && text.len() <= 512 && !text.chars().any(char::is_whitespace))
        .then(|| text.to_string())
}

/// 存 Key（系统凭据库，不进数据目录）。环境变量后端不能按名字分条，拒绝。
pub fn store_key(
    credentials: &dyn crate::auth::CredentialBackend,
    key: &str,
) -> Result<(), &'static str> {
    let key = clean_key(key).ok_or("err.import.xunji_key_invalid")?;
    if !credentials.supports_named_entries() {
        return Err("err.import.xunji_store_unnamed");
    }
    credentials
        .set(KEY_ACCOUNT, &key)
        .map_err(|_| "err.import.xunji_store_failed")
}

/// 读存着的 Key；没有或读不了都是 `None`。
pub fn read_key(credentials: &dyn crate::auth::CredentialBackend) -> Option<String> {
    if !credentials.supports_named_entries() {
        return None;
    }
    credentials
        .get(KEY_ACCOUNT)
        .ok()
        .flatten()
        .and_then(|key| clean_key(&key))
}

/// 删掉存着的 Key。
pub fn forget_key(credentials: &dyn crate::auth::CredentialBackend) -> Result<(), &'static str> {
    if !credentials.supports_named_entries() {
        return Ok(());
    }
    credentials
        .delete(KEY_ACCOUNT)
        .map_err(|_| "err.import.xunji_store_failed")
}

/// 「最近 `days` 天」：今天往回数，含今天，按本地日期。
pub fn recent_range(today: NaiveDate, days: u32) -> (NaiveDate, NaiveDate) {
    let days = days.clamp(1, MAX_DAYS);
    (today - chrono::Duration::days(i64::from(days) - 1), today)
}

/// 这一批的名字（导入记录里那一行）：`训记 2026-11-10 – 2026-12-09`。
pub fn batch_label(from: NaiveDate, to: NaiveDate) -> String {
    if from == to {
        format!("{from}")
    } else {
        format!("{from} – {to}")
    }
}

/// 拉取出错。界面按 `code` 出文案，`message` 只给日志，不含 Key。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum XunjiError {
    /// Key 被拒（401 / 403 / 接口说 apikey 无效）。
    Auth,
    /// 网络不通、超时。
    Network,
    /// 限频重试多次还是太频繁。
    RateLimited,
    /// 接口出错或返回读不懂。
    Upstream(String),
}

impl XunjiError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Auth => "err.import.xunji_auth",
            Self::Network => "err.import.xunji_network",
            Self::RateLimited => "err.import.xunji_rate_limited",
            Self::Upstream(_) => "err.import.xunji_upstream",
        }
    }
}

/// 从限频提示里读要等多久；不是限频返回 `None`。
pub fn retry_wait(text: &str) -> Option<Duration> {
    let lower = text.to_lowercase();
    if !lower.contains("too frequent") && !lower.contains("retry_after") {
        return None;
    }
    let number_after = |marker: &str| -> Option<f64> {
        let at = lower.find(marker)? + marker.len();
        let digits: String = lower[at..]
            .trim_start_matches(|c: char| !c.is_ascii_digit())
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        digits.parse().ok()
    };
    let seconds = number_after("retry_after_ms")
        .map(|ms| ms / 1000.0)
        .or_else(|| number_after("retry after"))
        .unwrap_or(15.0);
    Some(Duration::from_millis(
        (seconds.clamp(1.0, 60.0) * 1000.0) as u64 + 200,
    ))
}

/// 读一天。限频就按提示等，最多试几次。
pub async fn fetch_day(
    client: &reqwest::Client,
    key: &str,
    date: NaiveDate,
) -> Result<ParsedFile, XunjiError> {
    let body = json!({
        "schema_version": "train_open_api_v2",
        "datestr": date.format("%Y-%m-%d").to_string(),
        "include_full_data": true,
    });
    for _ in 0..5 {
        let response = client
            .post(TRAINS_URL)
            .bearer_auth(key)
            .json(&body)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|_| XunjiError::Network)?;
        let status = response.status();
        let text = response.text().await.map_err(|_| XunjiError::Network)?;
        if let Some(wait) = retry_wait(&text) {
            tokio::time::sleep(wait).await;
            continue;
        }
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(XunjiError::Auth);
        }
        if !status.is_success() {
            return Err(XunjiError::Upstream(format!("HTTP {}", status.as_u16())));
        }
        let value: Value =
            serde_json::from_str(&text).map_err(|_| XunjiError::Upstream("not json".into()))?;
        return match value.get("res") {
            Some(res @ Value::Object(_)) => Ok(parse_day(res)),
            // 没训练的那天，`res` 可能是空、null 或一句话。
            Some(Value::Null) | None if value.get("success") != Some(&Value::Bool(false)) => {
                Ok(ParsedFile::default())
            }
            _ => {
                let lower = text.to_lowercase();
                if lower.contains("apikey")
                    || lower.contains("api key")
                    || lower.contains("unauthor")
                {
                    Err(XunjiError::Auth)
                } else {
                    Err(XunjiError::Upstream("unexpected response".into()))
                }
            }
        };
    }
    Err(XunjiError::RateLimited)
}

/// 一段日期拉下来的结果。个别日子拉不下来不拖累别的日子：拉到的照常导入，没拉到的日期记在
/// `failed_days`，下次重导同一段会补上（已导入的训练重导时就地更新，不会重复）。
#[derive(Debug, Default)]
pub struct FetchedRange {
    pub parsed: ParsedFile,
    pub failed_days: Vec<NaiveDate>,
}

/// 读 `from..=to` 每一天，合成一份。按日期并发（[`CONCURRENCY`]）；任何一天 Key 被拒就整个停下。
/// 其余错误只记下那一天；一天都没拉到才报错。
pub async fn fetch_range(
    key: &str,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<FetchedRange, XunjiError> {
    let client = reqwest::Client::builder()
        .gzip(true)
        .build()
        .map_err(|_| XunjiError::Network)?;
    let mut days = from.iter_days().take_while(|day| *day <= to);
    let mut running = tokio::task::JoinSet::new();
    let mut merged = FetchedRange::default();
    let mut fetched = 0usize;
    let mut last_error: Option<XunjiError> = None;
    loop {
        while running.len() < CONCURRENCY {
            let Some(day) = days.next() else { break };
            let (client, key) = (client.clone(), key.to_string());
            running.spawn(async move { (day, fetch_day_retrying(&client, &key, day).await) });
        }
        let Some(joined) = running.join_next().await else {
            break;
        };
        let (day, result) = joined.map_err(|_| XunjiError::Network)?;
        match result {
            Ok(parsed) => {
                fetched += 1;
                merged.parsed.unreadable += parsed.unreadable;
                merged.parsed.activities.extend(parsed.activities);
            }
            Err(XunjiError::Auth) => return Err(XunjiError::Auth),
            Err(error) => {
                last_error = Some(error);
                merged.failed_days.push(day);
            }
        }
    }
    if fetched == 0 {
        if let Some(error) = last_error {
            return Err(error);
        }
    }
    merged.failed_days.sort();
    Ok(merged)
}

/// 网络抖一下、接口偶尔出错时同一天再试两次；Key 被拒、限频（`fetch_day` 里已经等过）不再试。
async fn fetch_day_retrying(
    client: &reqwest::Client,
    key: &str,
    date: NaiveDate,
) -> Result<ParsedFile, XunjiError> {
    let mut attempt = 0u64;
    loop {
        match fetch_day(client, key, date).await {
            Err(XunjiError::Network | XunjiError::Upstream(_)) if attempt < 2 => {
                attempt += 1;
                tokio::time::sleep(Duration::from_secs(2 * attempt)).await;
            }
            other => return other,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 虚构的一次训练：一组热身、两组卧推（一组没做完）、一组自重引体、一段有氧。
    fn sample_day() -> Value {
        json!({
            "trains": [{
                "title": "胸背日",
                "start": 1_765_000_000_000_i64,
                "end": 1_765_003_600_000_i64,
                "note": "calorie:291",
                "movements": [
                    {"name": "杠铃卧推", "sets": [
                        {"weight": 20, "reps": 12, "unit": "kg", "done": true, "setType": "热"},
                        {"weight": 60, "reps": 8, "unit": "kg", "done": true},
                        {"weight": 60, "reps": 6, "unit": "kg", "done": false}
                    ]},
                    {"name": "引体向上", "sets": [
                        {"weight": null, "reps": 10, "selfWeight": true, "done": true}
                    ]},
                    {"name": "哑铃弯举", "sets": [
                        {"weight": "25", "reps": "10", "unit": "lb", "done": true}
                    ]},
                    {"name": "跑步机", "cardio": true, "sets": [{"time": 600}]}
                ]
            }, {
                "title": "没有时间的一次",
                "movements": []
            }]
        })
    }

    #[test]
    fn a_day_becomes_strength_workouts_without_warmups_or_skipped_sets() {
        let parsed = parse_day(&sample_day());
        assert_eq!(parsed.unreadable, 1);
        assert_eq!(parsed.activities.len(), 1);
        let workout = &parsed.activities[0];
        assert_eq!(workout.sport, "strength");
        assert_eq!(workout.calories, Some(291));
        assert_eq!(workout.name.as_deref(), Some("胸背日"));
        let sets = &workout.decoded.as_ref().unwrap().strength_sets;
        assert_eq!(sets.len(), 3);
        assert_eq!(sets[0].exercise_name.as_deref(), Some("杠铃卧推"));
        assert_eq!((sets[0].reps, sets[0].weight_kg), (8, Some(60.0)));
        assert_eq!((sets[1].reps, sets[1].weight_kg), (10, None));
        // 自重引体：没有重量，但带着「自重」标记，界面不会写成「未记录」。
        assert_eq!(sets[1].bodyweight, Some(true));
        assert_eq!(sets[0].bodyweight, None);
        assert_eq!(sets[2].weight_unit, "lb");
        assert!((sets[2].weight_kg.unwrap() - 11.339_809).abs() < 1e-5);
        assert_eq!(
            sets.iter().map(|set| set.set_index).collect::<Vec<_>>(),
            vec![1, 2, 3]
        );
    }

    #[test]
    fn variants_timed_sets_and_supersets_keep_their_own_identity() {
        let mut day = sample_day();
        day["trains"][0]["movements"] = json!([
            {"name":"超级组", "sets":[{"reps":99, "items":[
                {"name":"上斜杠铃卧推", "set":{"reps":8}},
                {"name":"杠铃弯举", "set":{"reps":6}},
                {"name":"硬拉", "set":{"done":false,"reps":3}},
                {"name":"引体向上", "set":{"setType":"热","reps":2}}
            ]}]},
            {"name":"平板支撑_计时","sets":[{"time":45}]},
            {"name":"V-Bar 绳索下压","sets":[{"reps":5}]},
            {"name":"双杠臂屈伸_直上直下版","sets":[{"reps":4}]},
            {"name":"自编卧推拉伸","sets":[{"reps":3}]},
            {"name":"锤式弯举","sets":[{"reps":8}]}
        ]);
        let parsed = parse_day(&day);
        let sets = &parsed.activities[0].decoded.as_ref().unwrap().strength_sets;
        assert_eq!(sets.len(), 7);
        assert_eq!(
            sets[0].exercise_key.as_deref(),
            Some("incline_barbell_bench_press")
        );
        assert_eq!(sets[0].secondary_muscle_groups, ["triceps", "shoulders"]);
        assert_eq!(sets[1].muscle_group.as_deref(), Some("biceps"));
        assert_eq!((sets[2].duration_ms, sets[2].reps), (Some(45_000), 0));
        assert_eq!(sets[2].muscle_group.as_deref(), Some("core"));
        assert_eq!(sets[3].exercise_name.as_deref(), Some("V-Bar 绳索下压"));
        assert_eq!(
            sets[3].exercise_key.as_deref(),
            Some("v_bar_tricep_pushdowns")
        );
        assert_eq!(sets[4].muscle_group.as_deref(), Some("triceps"));
        assert!(sets[4].exercise_key.is_none());
        assert_eq!(sets[5].exercise_name.as_deref(), Some("自编卧推拉伸"));
        assert!(sets[5].muscle_group.is_none());
        assert!(sets[6].exercise_key.is_none());
        assert!(sets.iter().all(|set| set.action_code < -1));
    }

    #[test]
    fn drop_sets_count_as_their_own_sets_and_inherit_the_unit() {
        let mut day = sample_day();
        day["trains"][0]["movements"] = json!([
            {"name":"哑铃弯举", "sets":[{"weight":30, "reps":8, "unit":"lb", "done":true,
                "dropSets":[{"weight":20, "reps":6}, {"set":{"weight":10, "reps":5, "unit":"kg"}},
                            {"weight":5, "reps":4, "done":false}]}]},
            {"name":"平板支撑", "sets":[{"time":60, "reps":null}]}
        ]);
        let parsed = parse_day(&day);
        let sets = &parsed.activities[0].decoded.as_ref().unwrap().strength_sets;
        assert_eq!(sets.len(), 4);
        assert_eq!(
            sets.iter()
                .map(|set| (set.reps, set.weight_unit.as_str()))
                .collect::<Vec<_>>(),
            vec![(8, "lb"), (6, "lb"), (5, "kg"), (0, "kg")]
        );
        assert!((sets[1].weight_kg.unwrap() - 9.071_847).abs() < 1e-5);
        assert!(sets[..3]
            .iter()
            .all(|set| set.exercise_name.as_deref() == Some("哑铃弯举")));
        // 只记时长的平板支撑：没有次数也没有重量，只有用时。
        assert_eq!(
            (sets[3].duration_ms, sets[3].weight_kg),
            (Some(60_000), None)
        );
    }

    #[test]
    fn the_same_exercise_name_always_gets_the_same_negative_code() {
        let bench = action_code_for("杠铃卧推");
        assert_eq!(bench, action_code_for(" 杠铃卧推 "));
        assert_ne!(bench, action_code_for("引体向上"));
        assert!(bench < -1);
    }

    #[test]
    fn the_rate_limit_hint_is_read_in_seconds_or_milliseconds() {
        assert_eq!(
            retry_wait("too frequent, retry after 20s"),
            Some(Duration::from_millis(20_200))
        );
        assert_eq!(
            retry_wait(r#"{"retry_after_ms": 15000}"#),
            Some(Duration::from_millis(15_200))
        );
        assert_eq!(retry_wait(r#"{"res": {}}"#), None);
    }

    #[test]
    fn pasted_keys_are_trimmed_and_bearer_is_dropped() {
        assert_eq!(
            clean_key(
                "  Bearer abc123 
"
            )
            .as_deref(),
            Some("abc123")
        );
        assert_eq!(clean_key("abc 123"), None);
        assert_eq!(clean_key("   "), None);
        let (from, to) = recent_range(NaiveDate::from_ymd_opt(2026, 3, 1).unwrap(), 30);
        assert_eq!(
            (from.to_string(), to.to_string()),
            ("2026-01-31".into(), "2026-03-01".into())
        );
    }

    #[test]
    fn calories_are_found_in_strings_and_objects() {
        assert_eq!(calories_of(Some(&json!("calorie:180.6"))), Some(181));
        assert_eq!(calories_of(Some(&json!({"calorie": 95}))), Some(95));
        assert_eq!(calories_of(Some(&json!("felt good"))), None);
    }
}

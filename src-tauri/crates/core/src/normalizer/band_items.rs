//! 从手环数据条目里拆出睡眠、分阶段、心率与日指标（从 normalizer/mod.rs 拆出）。

use super::*;

pub(super) fn sleep_from_band_item(
    item: &Map<String, Value>,
    summary: &Map<String, Value>,
    sleep: &Map<String, Value>,
    scope: SourceScope,
    zone: Option<&str>,
) -> std::result::Result<SleepSession, String> {
    let start_time = first_value(sleep, &["st", "startTime", "start_time"])
        .and_then(parse_timestamp)
        .ok_or_else(|| "睡眠 summary 缺少开始时间".to_string())?;
    let end_time = first_value(sleep, &["ed", "endTime", "end_time"])
        .and_then(parse_timestamp)
        .ok_or_else(|| "睡眠 summary 缺少结束时间".to_string())?;
    if end_time <= start_time {
        return Err("睡眠结束时间不晚于开始时间".to_string());
    }

    let deep_minutes = optional_band_stage_minutes(sleep, &["dp", "deepMinutes"], &[5]);
    let light_minutes = optional_band_stage_minutes(sleep, &["lt", "lightMinutes"], &[4]);
    // 清醒只在有 `wk` 字段或真有 mode=7 段时才算知道。以前只要有 stage 数组
    // 就给 0，App 里改过的睡眠（不带清醒段）于是「清醒 0 分钟、睡着 = 在床」，
    // 和 App 对不上（10-30 / 11-01 反馈）。
    let awake_minutes = first_number(sleep, &["wk", "awakeMinutes"])
        .map(|value| value.round() as i32)
        .or_else(|| {
            let minutes = band_stage_minutes(sleep, 7);
            (minutes > 0).then_some(minutes)
        });
    let rem_from_field = first_number(sleep, &["rm", "remMinutes", "rem"])
        .map(|value| value.round() as i32)
        .filter(|value| *value >= 0);
    let rem_from_stages = band_stage_minutes(sleep, 8) + band_stage_minutes(sleep, 11);
    let span_minutes = (end_time - start_time).num_minutes().max(0) as i32;
    let rem_minutes = rem_from_field.or_else(|| (rem_from_stages > 0).then_some(rem_from_stages));
    // 睡着的时长：字段 > 在床 − 清醒（清醒确实知道时）> 深睡 + 浅睡 + REM。
    // 三样都没有才只剩在床时长可给，同时记进 time_in_bed 让界面知道它是什么
    // （库里这一列不能为空，和官方通道同一个兜法）。
    let staged_minutes = [deep_minutes, light_minutes, rem_minutes]
        .into_iter()
        .flatten()
        .sum::<i32>();
    let (duration_minutes, time_in_bed_minutes) =
        match first_number(sleep, &["duration", "durationMinutes"]) {
            Some(value) => (value.round() as i32, None),
            None => match awake_minutes {
                Some(awake) => ((span_minutes - awake).max(0), None),
                None if staged_minutes > 0 => (staged_minutes, None),
                None => (span_minutes, Some(span_minutes)),
            },
        };
    let source_device = device_id(item)
        .or_else(|| first_string(summary, &["sn"]))
        .filter(|value| !value.is_empty());
    let sleep_id = first_string(item, &["sleep_id", "sleepId", "id"]).unwrap_or_else(|| {
        format!(
            "band:{}:{}:{}",
            source_device.as_deref().unwrap_or("unknown"),
            start_time.timestamp(),
            end_time.timestamp()
        )
    });
    let stages = sleep_stages_from_band(item, summary, sleep, zone);

    Ok(SleepSession {
        sleep_id,
        start_time,
        end_time,
        score: first_number(sleep, &["ss", "score", "sleepScore"])
            .map(|value| value.round() as i32)
            .filter(|value| (0..=100).contains(value)),
        duration_minutes,
        deep_minutes,
        light_minutes,
        rem_minutes,
        awake_minutes,
        source_scope: scope,
        device_id: source_device,
        synced_at: None,
        time_in_bed_minutes,
        stages,
        wake_count: first_number(sleep, &["wc", "wakeCount"])
            .map(|value| value.round() as i32)
            .filter(|value| (0..=200).contains(value)),
    })
}

pub(super) fn sleep_from_flat_object(object: &Map<String, Value>) -> Option<SleepSession> {
    let sleep_id = first_string(object, &["sleep_id", "sleepId", "id", "sessionId"])?;
    let start_time =
        first_value(object, &["start_time", "startTime", "beginTime"]).and_then(parse_timestamp)?;
    let end_time =
        first_value(object, &["end_time", "endTime", "finishTime"]).and_then(parse_timestamp)?;
    if end_time <= start_time {
        return None;
    }
    let awake_minutes =
        first_number(object, &["awake_minutes", "awakeMinutes", "awake"]).map(duration_to_minutes);
    let source_device = device_id(object);
    let span_minutes = (end_time - start_time).num_minutes() as i32;
    Some(SleepSession {
        sleep_id,
        start_time,
        end_time,
        score: first_number(object, &["score", "sleepScore"]).map(|value| value as i32),
        duration_minutes: first_number(
            object,
            &["duration_minutes", "durationMinutes", "duration"],
        )
        .map(duration_to_minutes)
        .unwrap_or_else(|| match awake_minutes {
            Some(awake) => (span_minutes - awake).max(0),
            None => span_minutes.max(0),
        }),
        deep_minutes: first_number(object, &["deep_minutes", "deepMinutes", "deep"])
            .map(duration_to_minutes),
        light_minutes: first_number(object, &["light_minutes", "lightMinutes", "light"])
            .map(duration_to_minutes),
        rem_minutes: first_number(object, &["rem_minutes", "remMinutes", "rem"])
            .map(duration_to_minutes),
        awake_minutes,
        source_scope: source_scope(Some(object), source_device.as_deref()),
        device_id: source_device,
        synced_at: None,
        time_in_bed_minutes: None,
        stages: Vec::new(),
        wake_count: None,
    })
}

/// 云端 stage mode -> 阶段名。
///
/// 认不出来的返回 `unknown`，**不再返回 `awake`**。原来的写法（`_ =>
/// Some("awake")`，理由是「避免阶段条出现空洞」）意味着：Zepp 以后新增一个
/// mode，或者某款新表产生一个我们还不认识的 mode，ZeppBridge 会明确告诉用户
/// 「你那段时间醒着」。那是替用户编了一个事实，和这个项目「缺失就是缺失，
/// 不生成假零值」的原则直接冲突。
pub(super) fn sleep_stage_name(mode: i64) -> &'static str {
    match mode {
        5 => "deep",
        4 => "light",
        // 新固件 REM 也会编码为 11
        8 | 11 => "rem",
        7 => "awake",
        _ => "unknown",
    }
}

pub(super) fn sleep_stages_from_band(
    item: &Map<String, Value>,
    summary: &Map<String, Value>,
    sleep: &Map<String, Value>,
    zone: Option<&str>,
) -> Vec<SleepStageSlice> {
    let Some(date) = first_string(item, &["date_time", "date", "dayId"])
        .and_then(|value| NaiveDate::parse_from_str(&value, "%Y-%m-%d").ok())
    else {
        return Vec::new();
    };
    // 缺 tz 不能当成 UTC 0：旧固件经常不带这个字段，静默用 0 会把阶段整体平移几个时区。
    let Some(timezone_offset) = first_value(summary, &["tz"])
        .and_then(timezone_offset_seconds)
        .map(|value| value.clamp(-18 * 3600, 18 * 3600))
        .map(|value| effective_band_offset(value, date, zone))
    else {
        return Vec::new();
    };
    let Some(local_midnight) = date.and_hms_opt(0, 0, 0) else {
        return Vec::new();
    };
    let utc_midnight = DateTime::<Utc>::from_naive_utc_and_offset(
        local_midnight - Duration::seconds(timezone_offset),
        Utc,
    );
    let Some(stages) = sleep.get("stage").and_then(Value::as_array) else {
        return Vec::new();
    };

    let build = |anchor: DateTime<Utc>| -> Vec<SleepStageSlice> {
        stages
            .iter()
            .filter_map(Value::as_object)
            .filter_map(|stage| {
                let mode = first_number(stage, &["mode"])?.round() as i64;
                let name = sleep_stage_name(mode);
                let start = first_number(stage, &["start"])? as i64;
                let stop = first_number(stage, &["stop"])? as i64;
                if stop < start {
                    return None;
                }
                let start_time = add_minutes(anchor, start)?;
                let end_minutes = stop.checked_add(1)?;
                let end_time = add_minutes(anchor, end_minutes)?;
                if end_time <= start_time {
                    return None;
                }
                Some(SleepStageSlice {
                    stage: name.to_string(),
                    start_time,
                    end_time,
                    // 只有认不出来的才留原始码。认识的那四种留着没有信息量。
                    raw_mode: (name == "unknown").then_some(mode),
                })
            })
            .collect()
    };

    // stage.start/stop 是「入睡当夜」本地零点起的分钟数，跨午夜会 >= 1440；
    // 而 date_time 是醒来日。夜间睡眠必须锚到 date_time 前一日的零点，
    // 否则所有阶段整体 +24h（实测数据如此：stage 1460 分 = 醒来日 00:20）。
    // 午睡等按当日零点编码的片段，用与 [st, ed] 的重叠量自动选出当日锚点。
    let session_start =
        first_value(sleep, &["st", "startTime", "start_time"]).and_then(parse_timestamp);
    let session_end = first_value(sleep, &["ed", "endTime", "end_time"]).and_then(parse_timestamp);
    let prev_day = Duration::try_days(1)
        .and_then(|delta| utc_midnight.checked_sub_signed(delta))
        .map(build)
        .unwrap_or_default();
    match (session_start, session_end) {
        (Some(start), Some(end)) => {
            let same_day = build(utc_midnight);
            let overlap = |slices: &[SleepStageSlice]| -> i64 {
                slices
                    .iter()
                    .map(|slice| {
                        let from = slice.start_time.max(start);
                        let to = slice.end_time.min(end);
                        (to - from).num_seconds().max(0)
                    })
                    .sum()
            };
            if overlap(&same_day) > overlap(&prev_day) {
                same_day
            } else {
                prev_day
            }
        }
        _ => prev_day,
    }
}

pub(super) fn workout_has_track_geometry(object: &Map<String, Value>) -> bool {
    for key in [
        "latitude",
        "longitude",
        "lat",
        "lon",
        "lng",
        "track_points",
        "trackPoints",
        "gps_points",
        "gpsPoints",
        "route",
        "polyline",
    ] {
        match object.get(key) {
            Some(Value::Array(items)) if !items.is_empty() => return true,
            Some(Value::Number(number)) if number.as_f64().is_some_and(|value| value != 0.0) => {
                return true;
            }
            Some(Value::String(text))
                if !text.trim().is_empty() && key != "location" && !text.starts_with("ws") =>
            {
                return true;
            }
            _ => {}
        }
    }
    false
}

pub(super) fn workout_sample_count(object: &Map<String, Value>) -> i64 {
    for key in [
        "sample_count",
        "sampleCount",
        "hr_samples",
        "heartRateSamples",
        "samples",
    ] {
        match object.get(key) {
            Some(Value::Array(items)) => return items.len() as i64,
            Some(Value::Number(number)) => {
                if let Some(value) = number.as_i64().filter(|value| *value > 0) {
                    return value;
                }
            }
            _ => {}
        }
    }
    0
}

/// 阶段分钟：有字段用字段；没有字段但有 stage 数组，按 mode 求和（可以是 0）；
/// 字段和 stage 都没有则是「未提供」，不是 0。
pub(super) fn optional_band_stage_minutes(
    sleep: &Map<String, Value>,
    names: &[&str],
    modes: &[i64],
) -> Option<i32> {
    if let Some(value) = first_number(sleep, names) {
        return Some(value.round() as i32);
    }
    sleep.get("stage").and_then(Value::as_array)?;
    Some(
        modes
            .iter()
            .map(|mode| band_stage_minutes(sleep, *mode))
            .sum(),
    )
}

pub(super) fn band_stage_minutes(sleep: &Map<String, Value>, expected_mode: i64) -> i32 {
    sleep
        .get("stage")
        .and_then(Value::as_array)
        .map(|stages| {
            stages
                .iter()
                .filter_map(Value::as_object)
                .filter(|stage| {
                    first_number(stage, &["mode"])
                        .map(|value| value.round() as i64 == expected_mode)
                        .unwrap_or(false)
                })
                .filter_map(|stage| {
                    let start = first_number(stage, &["start"])? as i64;
                    let stop = first_number(stage, &["stop"])? as i64;
                    (stop >= start).then_some((stop - start + 1) as i32)
                })
                .sum()
        })
        .unwrap_or(0)
}

pub(super) fn heart_rate_from_band_item(
    item: &Map<String, Value>,
    decoded_summary: Option<&Value>,
    zone: Option<&str>,
) -> std::result::Result<Vec<MetricSample>, String> {
    let Some(encoded) = item.get("data_hr").and_then(Value::as_str) else {
        return Ok(Vec::new());
    };
    let day = first_string(item, &["date_time", "date", "dayId"])
        .and_then(|value| NaiveDate::parse_from_str(&value, "%Y-%m-%d").ok())
        .ok_or_else(|| "data_hr 缺少有效日期".to_string())?;
    let bytes = STANDARD
        .decode(encoded.trim())
        .map_err(|error| format!("data_hr Base64 无效: {error}"))?;
    // 缺 tz 不能当成 UTC 0：旧固件经常不带这个字段，静默用 0 会把这一天的
    // 心率样本整体平移几个时区（同一坑见 sleep_stages_from_band）。
    let Some(timezone_offset) = decoded_summary
        .and_then(Value::as_object)
        .and_then(|summary| first_value(summary, &["tz"]))
        .and_then(timezone_offset_seconds)
        .map(|value| value.clamp(-18 * 3600, 18 * 3600))
        .map(|value| effective_band_offset(value, day, zone))
    else {
        return Ok(Vec::new());
    };
    let local_midnight = day
        .and_hms_opt(0, 0, 0)
        .ok_or_else(|| "data_hr 日期无法构造".to_string())?;
    let utc_midnight = DateTime::<Utc>::from_naive_utc_and_offset(
        local_midnight - Duration::seconds(timezone_offset),
        Utc,
    );
    let source_device = device_id(item);
    Ok(bytes
        .into_iter()
        .take(1440)
        .enumerate()
        .filter(|(_, value)| (20..=240).contains(value))
        .map(|(minute, value)| MetricSample {
            metric: "heart_rate".into(),
            timestamp: utc_midnight + Duration::minutes(minute as i64),
            value: f64::from(value),
            unit: "bpm".into(),
            source_scope: SourceScope::Device,
            device_id: source_device.clone(),
        })
        .collect())
}

pub(super) fn daily_metrics_from_band_summary(
    item: &Map<String, Value>,
    summary: &Map<String, Value>,
    scope: SourceScope,
) -> Vec<DailyMetric> {
    let Some(date) = first_string(item, &["date_time", "date", "dayId"])
        .and_then(|value| NaiveDate::parse_from_str(&value, "%Y-%m-%d").ok())
        .map(|value| value.format("%Y-%m-%d").to_string())
    else {
        return Vec::new();
    };
    let source_device = device_id(item);
    let mut metrics = Vec::new();
    if let Some(sleep) = summary.get("slp").and_then(Value::as_object) {
        if let Some(value) =
            first_number(sleep, &["rhr"]).filter(|value| (20.0..=250.0).contains(value))
        {
            metrics.push(DailyMetric {
                date: date.clone(),
                metric: "resting_hr".into(),
                value,
                unit: "bpm".into(),
                source_scope: scope.clone(),
                device_id: source_device.clone(),
            });
        }
    }
    if let Some(activity) = summary.get("stp").and_then(Value::as_object) {
        for (metric, names, unit) in [
            ("steps", &["ttl"][..], "steps"),
            ("active_calories", &["cal"][..], "kcal"),
            ("distance", &["dis"][..], "m"),
        ] {
            if let Some(value) = first_number(activity, names).filter(|value| *value >= 0.0) {
                metrics.push(DailyMetric {
                    date: date.clone(),
                    metric: metric.into(),
                    value,
                    unit: unit.into(),
                    source_scope: scope.clone(),
                    device_id: source_device.clone(),
                });
            }
        }
    }
    metrics
}

pub(super) fn collect_charge_metrics(
    event: &Map<String, Value>,
    value: &Map<String, Value>,
    records: &mut Vec<DailyMetric>,
) -> usize {
    let Some(date) = summary_date(event, Some(value)) else {
        return 0;
    };
    let Some(samples) = value.get("samples").and_then(Value::as_array) else {
        return 0;
    };
    let latest = samples
        .iter()
        .filter_map(Value::as_object)
        .filter(|sample| {
            first_number(sample, &["total"])
                .map(|score| (0.0..=100.0).contains(&score))
                .unwrap_or(false)
        })
        .max_by_key(|sample| {
            first_number(sample, &["s", "offset"])
                .map(|offset| offset.round() as i64)
                .unwrap_or(0)
        });
    let Some(sample) = latest else {
        return 0;
    };
    let source_device = device_id(value).or_else(|| device_id(event));
    // The event object carries `eventType`; the inner value object does not,
    // and Charge is an account-level aggregate.
    let scope = source_scope(Some(event), source_device.as_deref());
    let mut count = 0;
    for (metric, field) in [
        ("hybrid_charge", "total"),
        ("physical_charge", "physical"),
        ("mental_charge", "mental"),
    ] {
        if let Some(score) = first_number(sample, &[field])
            .filter(|score| score.is_finite() && (0.0..=100.0).contains(score))
        {
            records.push(DailyMetric {
                date: date.clone(),
                metric: metric.into(),
                value: score,
                unit: "score".into(),
                source_scope: scope.clone(),
                device_id: source_device.clone(),
            });
            count += 1;
        }
    }
    count
}

/// 认得出、只是那天没有分数的 Charge 条目：日期取得到，`samples` 在，但每一格的
/// `total` 都是哨兵（手表那天没算出能量值时给 255）。
///
/// 它和「认不出的报文」要分开：按日入库以后，这样的一天单独成一条报文，把它当
/// 解析失败会让每次同步都报「有响应没有可识别记录」、并把好好的报文关进隔离表。
pub(super) fn is_scoreless_charge_day(event: &Map<String, Value>) -> bool {
    if first_string(event, &["eventType"]).as_deref() != Some("Charge") {
        return false;
    }
    let Some(value) = event.get("value").and_then(Value::as_object) else {
        return false;
    };
    let Some(samples) = value.get("samples").and_then(Value::as_array) else {
        return false;
    };
    summary_date(event, Some(value)).is_some()
        && !samples.is_empty()
        && samples.iter().all(|sample| {
            sample.as_object().is_some_and(|sample| {
                !first_number(sample, &["total"])
                    .is_some_and(|score| (0.0..=100.0).contains(&score))
            })
        })
}

/// `(指标名, 报文里的候选键, 单位, 可信区间)`。
///
/// 单独起个名字是因为 clippy 的 `type_complexity` 不收四元组套二元组，
/// 而这四样缺一不可 —— 尤其是区间：它就是那条「这个字段的哨兵值长什么样」
/// 的规则，每个字段都不一样，共用一条就等于把哨兵当读数写进库。
pub(super) type SentinelMetricSpec = (
    &'static str,
    &'static [&'static str],
    &'static str,
    (f64, f64),
);

pub(super) fn collect_daily_metrics(
    object: &Map<String, Value>,
    parent: Option<&Map<String, Value>>,
    source_device: Option<String>,
    records: &mut Vec<DailyMetric>,
) -> usize {
    let Some(date) = summary_date(object, parent) else {
        return 0;
    };
    let scope_source = parent.unwrap_or(object);
    let scope = source_scope(Some(scope_source), source_device.as_deref());
    let metric_fields: [(&str, &[&str], &str); 21] = [
        (
            "steps",
            &["steps", "step", "stepCount", "totalSteps"],
            "steps",
        ),
        (
            "calories",
            &["calories", "calorie", "totalCalories"],
            "kcal",
        ),
        (
            "active_minutes",
            &["activeMinutes", "totalBurningDuration"],
            "min",
        ),
        ("distance", &["distance", "totalDistance"], "m"),
        (
            "resting_hr",
            &["resting_hr", "restingHr", "restingHeartRate", "rhr"],
            "bpm",
        ),
        (
            "readiness",
            &["readiness", "readinessScore", "watchScore", "rdnsScore"],
            "score",
        ),
        ("physical_readiness", &["phyScore"], "score"),
        ("mental_readiness", &["mentScore"], "score"),
        ("hrv_readiness", &["hrvScore"], "score"),
        ("rhr_readiness", &["rhrScore"], "score"),
        ("skin_temp_readiness", &["skinTempScore"], "score"),
        ("afib_readiness", &["afibScore"], "score"),
        ("ahi_readiness", &["ahiScore"], "score"),
        (
            "bio_charge",
            &["bio_charge", "bioCharge", "bodyBattery", "chargeScore"],
            "score",
        ),
        (
            "hybrid_charge",
            &["hybrid_charge", "hybridCharge", "hybridChargeScore"],
            "score",
        ),
        (
            "training_load",
            &[
                "training_load",
                "trainingLoad",
                "wtlSum",
                "currnetDayTrainLoad",
            ],
            "load",
        ),
        (
            "vo2max",
            &[
                "vo2max",
                "vo2Max",
                "VO2_MAX",
                "VO2_max",
                "vo2_max_run",
                "vo2_max_walking",
            ],
            "ml/kg/min",
        ),
        ("stress", &["stress", "stressScore"], "score"),
        ("spo2", &["spo2", "bloodOxygen", "blood_oxygen"], "%"),
        ("running_distance", &["totalRunningDistance"], "m"),
        ("cycling_distance", &["totalCyclingDistance"], "m"),
    ];
    let mut count = 0;
    for (metric, names, unit) in metric_fields {
        if let Some(value) = first_number_from(object, parent, names).filter(|value| {
            value.is_finite()
                && !((metric == "readiness" || metric.ends_with("_readiness")) && *value == 255.0)
        }) {
            records.push(DailyMetric {
                date: date.clone(),
                metric: metric.into(),
                value,
                unit: unit.into(),
                source_scope: scope.clone(),
                device_id: source_device.clone(),
            });
            count += 1;
        }
    }

    // 云端汇总里一直有、以前没取出来的那批。
    //
    // 这些不能和上面那张表共用一条 `is_finite()`：这条流用**哨兵值**表示
    // 「没测到」，而每个字段的哨兵不一样。全部是对着本机 25 348 条 readiness
    // 记录数出来的：
    //
    // * `sleepHRV` 实测 44–133，`sleepRHR` 43–75，两个都没出现过哨兵；
    // * `hrvBaseline` / `rhrBaseline` 各有 7 条是 255 —— 这条流里 255 就是
    //   「没测到」（`afibScore` 整整 25 348 条全是 255）；
    // * `ahiBaseline` 有 7 条是 -1，其余落在 0–0.49 之间；
    // * 三个目标值是用户自己设的，0 表示没设，不是「目标是 0 步」。
    //
    // **没收 `phyBaseline` / `mentBaseLine`**：实测它们和 `phyScore` /
    // `mentScore` 在 25 348 条记录里**逐条完全相等**，不是基线，是同一个分数
    // 换了个名字。收进来只会在库里多两列一模一样的数。
    let sentinel_fields: [SentinelMetricSpec; 11] = [
        ("sleep_hrv", &["sleepHRV"], "ms", (1.0, 254.0)),
        ("sleep_rhr", &["sleepRHR"], "bpm", (25.0, 120.0)),
        ("hrv_baseline", &["hrvBaseline"], "ms", (1.0, 254.0)),
        ("rhr_baseline", &["rhrBaseline"], "bpm", (25.0, 120.0)),
        ("ahi_baseline", &["ahiBaseline"], "events/h", (0.0, 100.0)),
        ("step_goal", &["stepGoal"], "steps", (1.0, 100_000.0)),
        ("calorie_goal", &["calorieGoal"], "kcal", (1.0, 10_000.0)),
        (
            "active_minutes_goal",
            &["burningDurationGoal"],
            "min",
            (1.0, 1440.0),
        ),
        // WatchSportStatistics/SPORT_LOAD 随 7 日负荷 `wtlSum` 一起给的个人目标区间：
        // 最佳区间的下限、上限和「过量」线，和 `wtlSum` 同一刻度。
        (
            "training_load_optimal_min",
            &["wtlSumOptimalMin"],
            "load",
            (1.0, 10_000.0),
        ),
        (
            "training_load_optimal_max",
            &["wtlSumOptimalMax"],
            "load",
            (1.0, 10_000.0),
        ),
        (
            "training_load_overreaching",
            &["wtlSumOverreaching"],
            "load",
            (1.0, 10_000.0),
        ),
    ];
    for (metric, names, unit, range) in sentinel_fields {
        if let Some(value) = first_number_from(object, parent, names)
            .filter(|value| value.is_finite() && (range.0..=range.1).contains(value))
        {
            records.push(DailyMetric {
                date: date.clone(),
                metric: metric.into(),
                value,
                unit: unit.into(),
                source_scope: scope.clone(),
                device_id: source_device.clone(),
            });
            count += 1;
            // 准备度里的 `sleepRHR` 就是 Zepp App 首页和手表上显示的「静息心率」。手环睡眠汇总的
            // `rhr`（band_summary 写的 `resting_hr`）是另一条算法链，多数天和它相等，个别天差 1–4
            // bpm，用户对着 App 看就会觉得我们的数错了。所以再记一行 user_fused 的 `resting_hr`：
            // 读 `resting_hr` 的地方都先取 user_fused，于是有准备度的日子跟 App 一致，没有的日子
            // 仍用睡眠汇总的值。device_id 留空，不会和某块表的 device 行撞同一个唯一键互相覆盖。
            if metric == "sleep_rhr" {
                records.push(DailyMetric {
                    date: date.clone(),
                    metric: "resting_hr".into(),
                    value,
                    unit: unit.into(),
                    source_scope: SourceScope::UserFused,
                    device_id: None,
                });
                count += 1;
            }
        }
    }

    // 皮温：`skinTempCalibrated` 是相对个人基线的偏移，单位 0.01 °C（`+26` = 高 0.26 °C），
    // 不是绝对体温，所以入库成 °C 的偏移，不加任何假想的基准温度。`32767` 是「没测到」；
    // 本机 518 天实测落在 -49…+32，±10 °C 以外一律当成没测到。
    if let Some(value) = first_number_from(object, parent, &["skinTempCalibrated"])
        .filter(|value| value.is_finite() && (-1000.0..=1000.0).contains(value))
    {
        records.push(DailyMetric {
            date: date.clone(),
            metric: "skin_temp_deviation".into(),
            value: value / 100.0,
            unit: "°C".into(),
            source_scope: scope.clone(),
            device_id: source_device.clone(),
        });
        count += 1;
    }

    let event_type = parent
        .and_then(|value| first_string(value, &["eventType"]))
        .or_else(|| first_string(object, &["eventType"]));
    if count == 0 {
        let mapped_metric = match event_type.as_deref() {
            Some("Charge") => Some(("bio_charge", "score")),
            Some("readiness") => Some(("readiness", "score")),
            _ => None,
        };
        if let Some((metric, unit)) = mapped_metric {
            if let Some(value) = first_value(object, &["value", "score", "charge"])
                .and_then(parse_number)
                .filter(|value| value.is_finite() && !(metric == "readiness" && *value == 255.0))
            {
                records.push(DailyMetric {
                    date,
                    metric: metric.into(),
                    value,
                    unit: unit.into(),
                    source_scope: scope,
                    device_id: source_device,
                });
                count += 1;
            }
        }
    }
    count
}

/// 手环摘要 `tz`（秒）在这一天实际该用的偏移。
///
/// 2026-10 两位欧洲用户报「全部提前 1 小时」「4 点的数据显示成 5 点」，Zepp App 里却是对的：
/// `data_hr` / 睡眠阶段是从当地零点起的分钟序号，App 直接当钟点画；我们用 `tz` 换成 UTC，
/// 如果夏令时期间 `tz` 给的是**标准时**偏移，换出来就整体晚一小时。中国不过夏令时，
/// 开发库里看不出来，所以只在三条同时成立时才校正，其余一律原样：
/// - 知道设备的 IANA 时区；
/// - 这一天该时区处在夏令时（实际偏移 ≠ 标准偏移，标准偏移取 1 月 / 7 月两者较小的）；
/// - `tz` 恰好等于标准偏移。
///
/// `tz` 本来就带夏令时的报文（等于实际偏移）不受影响；切换日仍按一天一个偏移处理。
pub(crate) fn effective_band_offset(tz: i64, day: NaiveDate, zone: Option<&str>) -> i64 {
    let Some(zone) = zone.and_then(|name| jiff::tz::TimeZone::get(name).ok()) else {
        return tz;
    };
    let offset_at = |month: i8, day_of_month: i8| -> Option<i64> {
        let date = jiff::civil::Date::new(day.year() as i16, month, day_of_month).ok()?;
        let zoned = date.at(12, 0, 0, 0).to_zoned(zone.clone()).ok()?;
        Some(i64::from(zoned.offset().seconds()))
    };
    let (Some(actual), Some(january), Some(july)) = (
        offset_at(day.month() as i8, day.day() as i8),
        offset_at(1, 15),
        offset_at(7, 15),
    ) else {
        return tz;
    };
    let standard = january.min(july);
    if actual != standard && tz == standard {
        actual
    } else {
        tz
    }
}

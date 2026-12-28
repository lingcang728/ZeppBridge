//! Normalizer 的主入口：心率、手环数据、运动、HRV、日摘要（从 normalizer/mod.rs 拆出，逻辑不变）。

use super::*;

impl Normalizer {
    pub fn normalize_heart_rate(raw: &Value) -> Result<Vec<MetricSample>> {
        Self::normalize_heart_rate_with_diagnostics(raw)?.into_result("heart_rate")
    }

    pub fn normalize_heart_rate_with_diagnostics(
        raw: &Value,
    ) -> Result<NormalizedBatch<MetricSample>> {
        let items = extract_items(raw)?;
        let mut records = Vec::new();
        let mut diagnostics = Vec::new();
        // 认得出形状、只是编码没有对照样本的条目，和真看不懂的条目分开数：
        // 一页里只有前者时，这页是「未验证」，不是「解析失败」（#186）。
        let mut unverified = 0usize;
        let mut unreadable = 0usize;
        for (index, item) in items.iter().enumerate() {
            let object = item_object(item);
            let timestamp = object
                .and_then(|o| first_value(o, &["timestamp", "time", "timeStamp", "startTime"]))
                .and_then(parse_timestamp);
            let value =
                object.and_then(|o| first_number(o, &["value", "heartRate", "heart_rate", "hr"]));
            let (Some(timestamp), Some(value)) = (timestamp, value) else {
                // 观测到的第二种形状：`generatedTime` + base64 `heartRateData`。
                match object.and_then(packed_heart_rate_point) {
                    Some(PackedHeartRate::Reading(timestamp, value)) => {
                        // 0 bpm 是哨兵「没测到」，不是一次真实心跳——与主路径同一条规则。
                        if !value.is_finite() || !(1.0..=300.0).contains(&value) {
                            diagnostics.push(format!("item {index}: heart rate 数值无效"));
                            continue;
                        }
                        let device_id = object.and_then(device_id);
                        records.push(MetricSample {
                            metric: "heart_rate".into(),
                            timestamp,
                            value,
                            unit: "bpm".into(),
                            source_scope: source_scope(object, device_id.as_deref()),
                            device_id,
                        });
                        continue;
                    }
                    Some(PackedHeartRate::Unverified(diagnostic)) => {
                        unverified += 1;
                        diagnostics.push(format!("item {index}: {diagnostic}"));
                        continue;
                    }
                    Some(PackedHeartRate::Invalid(diagnostic)) => {
                        unreadable += 1;
                        diagnostics.push(format!("item {index}: {diagnostic}"));
                        continue;
                    }
                    None => {}
                }
                unreadable += 1;
                diagnostics.push(format!("item {index}: 缺少 timestamp/value"));
                continue;
            };
            // 0 bpm 是哨兵「没测到」，不是一次真实心跳。分数类指标的 0 不能走这条规则。
            if !value.is_finite() || !(1.0..=300.0).contains(&value) {
                diagnostics.push(format!("item {index}: heart rate 数值无效"));
                continue;
            }
            let device_id = object.and_then(device_id);
            records.push(MetricSample {
                metric: "heart_rate".into(),
                timestamp,
                value,
                unit: "bpm".into(),
                source_scope: source_scope(object, device_id.as_deref()),
                device_id,
            });
        }
        let capability = if records.is_empty() && unverified > 0 && unreadable == 0 {
            CapabilityStatus::Unverified
        } else {
            CapabilityStatus::Verified
        };
        Ok(NormalizedBatch {
            records,
            diagnostics,
            capability,
        })
    }

    /// 这页心率报文的形状认得出，但里面只有编码还没对照样本的打包读数
    /// （见 [`packed_heart_rate_point`]），一条也没读出来。同步把它记成
    /// 「未验证」而不是「解析失败」：没有一条是看不懂的坏数据，只是还不敢猜。
    pub fn heart_rate_payload_is_unverified(raw: &Value) -> bool {
        Self::normalize_heart_rate_with_diagnostics(raw).is_ok_and(|batch| {
            batch.records.is_empty() && batch.capability == CapabilityStatus::Unverified
        })
    }

    pub fn normalize_band_data(raw: &Value) -> Result<BandNormalizedData> {
        Self::normalize_band_data_in_zone(raw, None)
    }

    /// 同 [`Self::normalize_band_data`]，另带设备的 IANA 时区（`device_identities.timezone`），
    /// 用来校正夏令时期间摘要 `tz` 少算的那一小时（见 [`effective_band_offset`]）。
    pub fn normalize_band_data_in_zone(
        raw: &Value,
        zone: Option<&str>,
    ) -> Result<BandNormalizedData> {
        let items = extract_items(raw)?;
        let mut sleep_sessions = Vec::new();
        let mut heart_rate_samples = Vec::new();
        let mut daily_metrics = Vec::new();
        let mut diagnostics = Vec::new();

        for (index, item) in items.iter().enumerate() {
            let Some(object) = item.as_object() else {
                diagnostics.push(format!("item {index}: 不是对象"));
                continue;
            };
            let source_device = device_id(object);
            let source_scope = if source_device.is_some() {
                SourceScope::Device
            } else {
                SourceScope::Unknown
            };

            let decoded_summary =
                object
                    .get("summary")
                    .and_then(Value::as_str)
                    .and_then(|encoded| match decode_base64_json(encoded) {
                        Ok(value) => Some(value),
                        Err(error) => {
                            diagnostics.push(format!("item {index}: summary 解码失败: {error}"));
                            None
                        }
                    });

            if let Some(summary) = decoded_summary.as_ref().and_then(Value::as_object) {
                if let Some(sleep) = summary.get("slp").and_then(Value::as_object) {
                    match sleep_from_band_item(object, summary, sleep, source_scope.clone(), zone) {
                        Ok(session) => {
                            if session.stages.is_empty()
                                && sleep
                                    .get("stage")
                                    .and_then(Value::as_array)
                                    .is_some_and(|stages| !stages.is_empty())
                                && first_value(summary, &["tz"]).is_none()
                            {
                                diagnostics.push(format!(
                                    "item {index}: 睡眠阶段缺少 tz，未按 UTC 臆造时刻"
                                ));
                            }
                            sleep_sessions.push(session);
                        }
                        Err(message) => diagnostics.push(format!("item {index}: {message}")),
                    }
                }
                daily_metrics.extend(daily_metrics_from_band_summary(
                    object,
                    summary,
                    source_scope.clone(),
                ));
            } else if let Some(session) = sleep_from_flat_object(object) {
                sleep_sessions.push(session);
            }

            match heart_rate_from_band_item(object, decoded_summary.as_ref(), zone) {
                Ok(samples) => heart_rate_samples.extend(samples),
                Err(message) => diagnostics.push(format!("item {index}: {message}")),
            }
        }

        let capability = if sleep_sessions.is_empty()
            && heart_rate_samples.is_empty()
            && daily_metrics.is_empty()
        {
            CapabilityStatus::Unverified
        } else {
            CapabilityStatus::Verified
        };

        Ok(BandNormalizedData {
            sleep_sessions,
            heart_rate_samples,
            daily_metrics,
            diagnostics,
            capability,
        })
    }

    pub fn normalize_workouts_with_sport(raw: &Value, sport: Option<&str>) -> Result<Vec<Workout>> {
        Self::normalize_workouts_with_diagnostics_and_sport(raw, sport)?.into_result("workouts")
    }

    pub(super) fn normalize_workouts_with_diagnostics_and_sport(
        raw: &Value,
        sport: Option<&str>,
    ) -> Result<NormalizedBatch<Workout>> {
        Self::normalize_workouts_with_context_batch(raw, sport, |_| Ok(None))
    }

    /// Resolve a stored device identity only for the identifier carried by
    /// this workout. Missing identifiers deliberately do not call the resolver.
    pub fn normalize_workouts_with_device_context(
        raw: &Value,
        sport: Option<&str>,
        resolver: impl FnMut(&str) -> Result<Option<String>>,
    ) -> Result<Vec<Workout>> {
        Self::normalize_workouts_with_context_batch(raw, sport, resolver)?.into_result("workouts")
    }

    fn normalize_workouts_with_context_batch(
        raw: &Value,
        _sport: Option<&str>,
        mut resolver: impl FnMut(&str) -> Result<Option<String>>,
    ) -> Result<NormalizedBatch<Workout>> {
        let items = extract_items(raw)?;
        let mut records = Vec::new();
        let mut diagnostics = Vec::new();
        for (index, item) in items.iter().enumerate() {
            let Some(object) = item_object(item) else {
                diagnostics.push(format!("item {index}: 不是对象"));
                continue;
            };
            let start = first_value(object, &["start_time", "startTime", "beginTime", "trackid"])
                .and_then(parse_timestamp);
            let end = first_value(object, &["end_time", "endTime", "finishTime"])
                .and_then(parse_timestamp);
            let (Some(start_time), Some(end_time)) = (start, end) else {
                diagnostics.push(format!("item {index}: 缺少 workout start/end"));
                continue;
            };
            if end_time <= start_time {
                diagnostics.push(format!("item {index}: workout end 不晚于 start"));
                continue;
            }
            // The endpoint path is fetch provenance, not type evidence.
            // `/v1/sport/run/history.json` can return every activity, so using
            // `sport == run` here silently relabels unknown strength/custom
            // codes as outdoor runs. Keep unknown numeric facts explicit.
            let zepp_type =
                first_number(object, &["type", "sport_mode"]).map(|value| value.round() as i32);
            let explicit_type = first_string(
                object,
                &[
                    "workout_type",
                    "sportType",
                    "sport_title",
                    "sportTitle",
                    "sport_name",
                    "sportName",
                ],
            );
            let (workout_type, type_source) = if let Some(code) = zepp_type {
                let device_source =
                    first_number(object, &["deviceSource", "device_source"]).map(|v| v as i64);
                let device_name = first_string(object, &["deviceName", "productName", "modelName"]);
                let local_device = if code == 15 {
                    match device_id(object) {
                        Some(id) => resolver(&id)?,
                        None => None,
                    }
                } else {
                    None
                };
                match crate::sport_catalog::resolve_cloud_with_device(
                    i64::from(code),
                    device_source,
                    device_name.as_deref(),
                    local_device.as_deref(),
                ) {
                    Some(mapped) => (mapped.to_owned(), "numeric_mapped".to_owned()),
                    None => match explicit_type {
                        Some(value) => (normalize_type_text(&value), "string_field".to_owned()),
                        None => (format!("unknown:{code}"), "unknown_code".to_owned()),
                    },
                }
            } else if let Some(value) = explicit_type {
                (normalize_type_text(&value), "string_field".to_owned())
            } else {
                ("unknown".to_owned(), "missing".to_owned())
            };
            let workout_id = first_string(
                object,
                &["workout_id", "workoutId", "trackId", "trackid", "id"],
            )
            .unwrap_or_else(|| {
                // Stable fallback for responses that omit an official id.
                format!(
                    "{workout_type}:{}:{}",
                    start_time.timestamp(),
                    end_time.timestamp()
                )
            });
            let source_device = device_id(object);
            records.push(Workout {
                workout_id,
                workout_type: workout_type.clone(),
                normalized_type: workout_type.clone(),
                type_source,
                user_override: None,
                effective_type: workout_type,
                custom_label: None,
                start_time,
                end_time,
                distance_meters: first_number(
                    object,
                    &["distance_meters", "distanceMeters", "distance", "dis"],
                ),
                // 和下面 min_hr/total_steps 等字段同一条规则：负数是「没测到」
                // 的哨兵，不是真实读数，滤掉而不是原样存进去。
                calories: first_number(object, &["calories", "calorie"])
                    .filter(|value| *value >= 0.0)
                    .map(|v| v as i32),
                avg_hr: first_number(
                    object,
                    &["avg_hr", "avgHr", "averageHeartRate", "avg_heart_rate"],
                )
                .filter(|value| *value > 0.0)
                .map(|v| v as i32),
                max_hr: first_number(
                    object,
                    &["max_hr", "maxHr", "maximumHeartRate", "max_heart_rate"],
                )
                .filter(|value| *value > 0.0)
                .map(|v| v as i32),
                // Zepp reports "not measured" as a negative sentinel, and only
                // running-type activities produce VO2 max at all: `-1` covers
                // 103 of 172 local workouts. Keeping it would hand downstream
                // readers a fabricated number, so it becomes null; the raw
                // payload still holds the original value.
                training_load: first_number(
                    object,
                    &[
                        "training_load",
                        "trainingLoad",
                        "trainLoad",
                        "exercise_load",
                    ],
                )
                .filter(|value| *value >= 0.0),
                vo2max: first_number(object, &["vo2max", "vo2Max", "VO2_MAX", "VO2_max"])
                    .filter(|value| *value > 0.0),
                // 下面这些字段云端一直在给，只是以前一个都没取。每一个的
                // 「没测到」哨兵不一样，所以逐个写清楚，不共用一条规则。
                min_hr: first_number(object, &["min_heart_rate", "minHeartRate", "min_hr"])
                    .filter(|value| *value > 0.0)
                    .map(|value| value as i32),
                // 0 步对骑行来说是事实，对健走来说是「没测到」。分不开，所以
                // 一律只收正数——真的 0 步的运动也没有什么可展示的。
                total_steps: first_number(object, &["total_step", "totalStep", "steps"])
                    .filter(|value| *value > 0.0)
                    .map(|value| value as i32),
                moving_seconds: first_number(object, &["run_time", "runTime", "sportTime"])
                    .filter(|value| *value > 0.0)
                    .map(|value| value as i64),
                // 云端给两套：`elevationGain` 是厘米，`altitude_ascend` 是取整
                // 的米。优先厘米那份，它没被提前四舍五入。
                elevation_gain_m: first_number(object, &["elevationGain", "elevation_gain"])
                    .filter(|value| *value >= 0.0)
                    .map(|value| value / 100.0)
                    .or_else(|| {
                        first_number(object, &["altitude_ascend", "altitudeAscend"])
                            .filter(|value| *value >= 0.0)
                    }),
                elevation_loss_m: first_number(object, &["elevationLoss", "elevation_loss"])
                    .filter(|value| *value >= 0.0)
                    .map(|value| value / 100.0)
                    .or_else(|| {
                        first_number(object, &["altitude_descend", "altitudeDescend"])
                            .filter(|value| *value >= 0.0)
                    }),
                // 海拔同样是厘米。实测对得上解析出来的逐秒序列：一次健走
                // `highestAltitude` 9178 cm，序列最大值 91.78 m。
                max_altitude_m: first_number(object, &["highestAltitude", "max_altitude"])
                    .filter(|value| value.is_finite())
                    .map(|value| value / 100.0),
                min_altitude_m: first_number(object, &["lowestAltitude", "min_altitude"])
                    .filter(|value| value.is_finite())
                    .map(|value| value / 100.0),
                // 训练效果存的是十倍整数：22 表示 2.2。
                training_effect: first_number(object, &["te", "trainingEffect"])
                    .filter(|value| *value > 0.0)
                    .map(|value| value / 10.0),
                anaerobic_training_effect: first_number(
                    object,
                    &["anaerobic_te", "anaerobicTrainingEffect"],
                )
                .filter(|value| *value > 0.0)
                .map(|value| value / 10.0),
                rpe: first_number(object, &["rpe"])
                    .filter(|value| *value > 0.0)
                    .map(|value| value as i32),
                // 步频单位是步/分，和云端的 `max_frequency` / `avg_stride_length`
                // 对过账，见 export_fit 里那张表。
                avg_cadence_spm: first_number(object, &["avg_frequency", "avgFrequency"])
                    .filter(|value| *value > 0.0),
                max_cadence_spm: first_number(object, &["max_frequency", "maxFrequency"])
                    .filter(|value| *value > 0.0),
                avg_stride_cm: first_number(object, &["avg_stride_length", "avgStrideLength"])
                    .filter(|value| *value > 0.0),
                // 骑行踏频（转/分），踏频传感器或表自己测的；没测到是 -1。
                avg_cadence_rpm: first_number(object, &["avg_cadence", "avgCadence"])
                    .filter(|value| *value > 0.0 && *value < 300.0),
                max_cadence_rpm: first_number(object, &["max_cadence", "maxCadence"])
                    .filter(|value| *value > 0.0 && *value < 300.0),
                // 没选鞋时云端给的是空串，当成没有。
                gear_id: first_string(object, &["gearId", "gear_id"])
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty()),
                hr_zones: parse_heart_range(first_string(object, &["heart_range"]).as_deref()),
                source_scope: source_scope(Some(object), source_device.as_deref()),
                device_id: source_device,
                synced_at: None,
                // geohash `location` 不是轨迹。history 摘要没有 lat/lon 点。
                gps_available: workout_has_track_geometry(object),
                sample_count: workout_sample_count(object),
                zepp_source: first_string(object, &["source"]),
                zepp_type,
                local_trim: None,
                sport_title: None,
                memo: None,
                swim: None,
                cloud_summary: None,
                heart_rate_recovery: None,
            });
        }
        Ok(NormalizedBatch {
            records,
            diagnostics,
            capability: CapabilityStatus::Verified,
        })
    }

    pub fn extract_workout_strength_summaries(
        raw: &Value,
    ) -> BTreeMap<String, crate::decoder::strength::HistoryStrengthSummary> {
        let Ok(items) = extract_items(raw) else {
            return BTreeMap::new();
        };
        let mut out = BTreeMap::new();
        for item in items {
            let Some(object) = item_object(item) else {
                continue;
            };
            let start = first_value(object, &["start_time", "startTime", "beginTime", "trackid"])
                .and_then(parse_timestamp);
            let end = first_value(object, &["end_time", "endTime", "finishTime"])
                .and_then(parse_timestamp);
            let (Some(start_time), Some(end_time)) = (start, end) else {
                continue;
            };
            if end_time <= start_time {
                continue;
            }
            let zepp_type =
                first_number(object, &["type", "sport_mode"]).map(|value| value.round() as i32);
            let explicit_type = first_string(
                object,
                &[
                    "workout_type",
                    "sportType",
                    "sport_title",
                    "sportTitle",
                    "sport_name",
                    "sportName",
                ],
            );
            let workout_type = if let Some(code) = zepp_type {
                let device_source =
                    first_number(object, &["deviceSource", "device_source"]).map(|v| v as i64);
                let device_name = first_string(object, &["deviceName", "productName", "modelName"]);
                match crate::sport_catalog::resolve_cloud_with_device(
                    i64::from(code),
                    device_source,
                    device_name.as_deref(),
                    None,
                ) {
                    Some(mapped) => mapped.to_owned(),
                    None => match explicit_type {
                        Some(value) => normalize_type_text(&value),
                        None => format!("unknown:{code}"),
                    },
                }
            } else if let Some(value) = explicit_type {
                normalize_type_text(&value)
            } else {
                "unknown".to_owned()
            };

            let groups = crate::decoder::strength::parse_history_strength_groups(first_value(
                object,
                &["strength_training_group", "strengthTrainingGroup"],
            ));
            let is_strength =
                zepp_type == Some(52) || workout_type == "strength" || !groups.is_empty();
            if !is_strength {
                continue;
            }

            let workout_id = first_string(
                object,
                &["workout_id", "workoutId", "trackId", "trackid", "id"],
            )
            .unwrap_or_else(|| {
                format!(
                    "{workout_type}:{}:{}",
                    start_time.timestamp(),
                    end_time.timestamp()
                )
            });

            let total_sets = first_number(
                object,
                &["total_group", "totalGroup", "strength_total_sets"],
            )
            .filter(|value| *value > 0.0)
            // 只存云端自己给的总组数：它会作为「Zepp 汇总值」原样交出去，没有就留空，
            // 不拿逐组列表的条数冒充（列表条数在读的时候另算）。
            .map(|value| value.round() as i32);

            let total_reps =
                first_number(object, &["strength_total_reps", "total_reps", "totalReps"])
                    .filter(|value| *value >= 0.0)
                    .map(|value| value.round() as i32)
                    .or_else(|| {
                        (!groups.is_empty()).then(|| groups.iter().map(|g| g.reps.max(0)).sum())
                    });

            let rest_seconds = first_number(
                object,
                &[
                    "restTimeBetweenGroupsWithMillis",
                    "rest_time_between_groups_with_millis",
                ],
            )
            .filter(|value| *value >= 0.0)
            .map(|value| (value / 1000.0).round() as i64)
            .or_else(|| {
                first_number(
                    object,
                    &[
                        "rope_skipping_rest_time",
                        "ropeSkippingRestTime",
                        "rest_seconds",
                        "restTime",
                    ],
                )
                .filter(|value| *value >= 0.0)
                .map(|value| value.round() as i64)
            });

            let groups_json = (!groups.is_empty())
                .then(|| serde_json::to_string(&groups).ok())
                .flatten();

            if total_sets.is_some()
                || total_reps.is_some()
                || rest_seconds.is_some()
                || groups_json.is_some()
            {
                out.insert(
                    workout_id,
                    crate::decoder::strength::HistoryStrengthSummary {
                        total_sets,
                        total_reps,
                        rest_seconds,
                        groups_json,
                    },
                );
            }
        }
        out
    }

    /// 历史摘要里运动自己的标题（`sport_title`，Zepp App 列表里那一行，用户能改）和
    /// 泳池游泳的整场汇总。都没有的运动不出现在结果里。
    ///
    /// 记录编号的认法和 [`Self::normalize_workouts_with_device_context`] 一样：先看
    /// 云端给的编号字段，没有才用「类型:起:止」拼。
    pub fn extract_workout_history_extras(raw: &Value) -> BTreeMap<String, WorkoutHistoryExtras> {
        let Ok(items) = extract_items(raw) else {
            return BTreeMap::new();
        };
        let mut out = BTreeMap::new();
        for item in items {
            let Some(object) = item_object(item) else {
                continue;
            };
            let zepp_type =
                first_number(object, &["type", "sport_mode"]).map(|value| value.round() as i32);
            let title = object
                .get("sport_title")
                .or_else(|| object.get("sportTitle"))
                .and_then(Value::as_str)
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty());
            let swim = crate::decoder::swim_summary::history_swim_summary(object, zepp_type);
            let cloud = crate::decoder::workout_cloud_summary::history_cloud_summary(object);
            if title.is_none() && swim.is_none() && cloud.is_none() {
                continue;
            }
            let Some(workout_id) = first_string(
                object,
                &["workout_id", "workoutId", "trackId", "trackid", "id"],
            ) else {
                continue;
            };
            out.insert(
                workout_id,
                WorkoutHistoryExtras {
                    title,
                    swim_json: swim.and_then(|summary| serde_json::to_string(&summary).ok()),
                    cloud_json: cloud.and_then(|summary| serde_json::to_string(&summary).ok()),
                },
            );
        }
        out
    }

    pub fn normalize_hrv(raw: &Value) -> Result<Vec<MetricSample>> {
        Self::normalize_hrv_with_diagnostics(raw)?.into_result("hrv")
    }

    pub fn normalize_hrv_with_diagnostics(raw: &Value) -> Result<NormalizedBatch<MetricSample>> {
        let items = extract_items(raw)?;
        let mut records = Vec::new();
        let mut diagnostics = Vec::new();
        for (index, item) in items.iter().enumerate() {
            let Some(object) = item_object(item) else {
                diagnostics.push(format!("item {index}: 不是对象"));
                continue;
            };
            if let Some(event_value) = object.get("value").and_then(Value::as_object) {
                if let Some(samples) = event_value.get("samples").and_then(Value::as_array) {
                    let base = first_value(event_value, &["startTime", "start_time"])
                        .and_then(parse_timestamp);
                    let source_device = device_id(event_value).or_else(|| device_id(object));
                    for (sample_index, sample) in samples.iter().enumerate() {
                        let Some(sample) = sample.as_object() else {
                            diagnostics
                                .push(format!("item {index} sample {sample_index}: 不是对象"));
                            continue;
                        };
                        let timestamp = first_value(sample, &["timestamp", "time"])
                            .and_then(parse_timestamp)
                            .or_else(|| {
                                let offset_ms = first_number(sample, &["s", "offset"])? as i64;
                                base.and_then(|value| add_milliseconds(value, offset_ms))
                            });
                        let hrv = first_value(sample, &["sdnn", "rmssd", "hrv", "value"])
                            .and_then(parse_number);
                        let (Some(timestamp), Some(sample_value)) = (timestamp, hrv) else {
                            diagnostics.push(format!(
                                "item {index} sample {sample_index}: 缺少 HRV timestamp/value"
                            ));
                            continue;
                        };
                        if sample_value.is_finite() && sample_value >= 0.0 {
                            records.push(MetricSample {
                                metric: "hrv".into(),
                                timestamp,
                                value: sample_value,
                                unit: "ms".into(),
                                source_scope: source_scope(
                                    Some(event_value),
                                    source_device.as_deref(),
                                ),
                                device_id: source_device.clone(),
                            });
                        }
                    }
                    continue;
                }
            }
            let timestamp = first_value(object, &["timestamp", "time", "date", "dayId"])
                .and_then(parse_timestamp_or_date);
            let value =
                first_value(object, &["value", "hrv", "sdnn", "rmssd"]).and_then(parse_number);
            let (Some(timestamp), Some(value)) = (timestamp, value) else {
                diagnostics.push(format!("item {index}: 缺少 HRV timestamp/value"));
                continue;
            };
            if !value.is_finite() || value < 0.0 {
                diagnostics.push(format!("item {index}: HRV 数值无效"));
                continue;
            }
            let source_device = device_id(object);
            records.push(MetricSample {
                metric: "hrv".into(),
                timestamp,
                value,
                unit: "ms".into(),
                source_scope: source_scope(Some(object), source_device.as_deref()),
                device_id: source_device,
            });
        }
        Ok(NormalizedBatch {
            records,
            diagnostics,
            capability: CapabilityStatus::Verified,
        })
    }

    pub fn normalize_daily_summary(raw: &Value) -> Result<Vec<DailyMetric>> {
        let batch = Self::normalize_daily_summary_with_diagnostics(raw)?;
        // 全是「那天没有 Charge 分数」的条目：认得出，只是没有值。按日入库以后这
        // 很常见（一个月里总有一两天），不能当成解析失败。
        if batch.records.is_empty()
            && extract_items(raw)?
                .iter()
                .all(|item| item.as_object().is_some_and(is_scoreless_charge_day))
        {
            return Ok(Vec::new());
        }
        batch.into_result("daily_summary")
    }

    pub fn normalize_daily_summary_with_diagnostics(
        raw: &Value,
    ) -> Result<NormalizedBatch<DailyMetric>> {
        let items = extract_items(raw)?;
        let mut indexed_items = items.iter().enumerate().collect::<Vec<_>>();
        // 有明确日历日的条目排在后面：canonical 按插入覆盖，date-only 不能输给
        // 仅有 epoch、按 UTC 切日的回退值。
        indexed_items.sort_by_key(|(_, item)| daily_summary_sort_key(item));
        let mut records = Vec::new();
        let mut diagnostics = Vec::new();
        for (index, item) in indexed_items {
            let Some(object) = item.as_object() else {
                diagnostics.push(format!("item {index}: 不是对象"));
                continue;
            };
            let event_value = object.get("value").and_then(Value::as_object);
            let mut item_count = 0usize;
            let event_type = first_string(object, &["eventType"]);
            if event_type.as_deref() == Some("Charge") {
                if let Some(value) = event_value {
                    item_count += collect_charge_metrics(object, value, &mut records);
                }
            } else if let Some(samples) = event_value
                .and_then(|value| value.get("samples"))
                .and_then(Value::as_array)
            {
                let parent_device = event_value
                    .and_then(device_id)
                    .or_else(|| device_id(object));
                for sample in samples {
                    let Some(sample) = sample.as_object() else {
                        continue;
                    };
                    item_count += collect_daily_metrics(
                        sample,
                        Some(object),
                        parent_device.clone(),
                        &mut records,
                    );
                }
            } else {
                item_count += collect_daily_metrics(
                    object,
                    event_value,
                    event_value
                        .and_then(device_id)
                        .or_else(|| device_id(object)),
                    &mut records,
                );
            }
            if item_count == 0 {
                diagnostics.push(format!("item {index}: 没有已知 daily metric 字段"));
            }
        }
        let mut canonical = BTreeMap::new();
        for record in records {
            let key = (
                record.date.clone(),
                record.metric.clone(),
                record.source_scope.as_str().to_string(),
                record.device_id.clone().unwrap_or_default(),
            );
            canonical.insert(key, record);
        }
        Ok(NormalizedBatch {
            records: canonical.into_values().collect(),
            diagnostics,
            capability: CapabilityStatus::Verified,
        })
    }

    pub fn band_capability(raw: &Value) -> CapabilityStatus {
        Self::normalize_band_data(raw)
            .map(|result| result.capability)
            .unwrap_or(CapabilityStatus::Unverified)
    }
}

/// `/users/{id}/heartRate` 的第二种已观测 item 形状（2026-10-06，一个真实账号，
/// 见 main #124）：
///
/// ```json
/// { "items": [ { "deviceId": "D8…", "deviceSource": 10551552,
///                "generatedTime": 1791095423, "heartRateData": "Xg==",
///                "timeZone": "8", "type": 2 } ] }
/// ```
///
/// `heartRateData` 是 base64 字节串。已验证的语义只有一种：**单字节即一次
/// 读数**（`"Xg=="` = `[0x5E]` = 94 bpm，与手表同时刻的单次测量一致）。
/// 多字节没有任何对照样本，只接受一个字节，多字节报诊断跳过。
///
/// base64 的只有 `type: 2`。另一个区域的账号（#186）回的是 `type: 1`：
/// 字符串就是十进制 bpm（`"72"`、`"104"`），不是 base64。两位数字当 base64 读
/// 必然是末位带多余比特的非规范编码，三位数字则像两字节串，所以先认数字。
/// 其他样子的 `type: 1` 没有对照样本，报诊断跳过，不猜。
/// 没有 `type` 的条目按已验证的单字节读。
///
/// `generatedTime` 是 Unix **秒**（1791095423 = 2026-10-04T06:30:23Z）；
/// `parse_timestamp` 的秒/毫秒分界正好能处理它。
///
/// 返回 `None` = 不是这个形状，走原来的 `缺少 timestamp/value` 诊断。
fn packed_heart_rate_point(object: &Map<String, Value>) -> Option<PackedHeartRate> {
    let encoded = first_value(object, &["heartRateData"]).and_then(Value::as_str)?;
    let timestamp = first_number(object, &["generatedTime", "createTime"])
        .filter(|value| value.is_finite() && *value > 0.0)
        .and_then(|seconds| parse_timestamp(&Value::from(seconds)))?;
    let encoded = encoded.trim();
    if first_number(object, &["type"]) == Some(1.0) && matches!(encoded.len(), 2 | 3) {
        // 两三个数字：`type: 1` 直接写十进制 bpm，不是 base64。
        if encoded.bytes().all(|byte| byte.is_ascii_digit()) {
            let reading = encoded.parse::<f64>().ok()?;
            return Some(PackedHeartRate::Reading(timestamp, reading));
        }
    }
    let bytes = match PADDING_OPTIONAL.decode(encoded) {
        Ok(bytes) => bytes,
        // 字符都合法、只是末位多出比特：是 base64，但不是规范编码，不能把它读成数。
        Err(_) if PADDING_OPTIONAL_TRAILING_BITS.decode(encoded).is_ok() => {
            return Some(PackedHeartRate::Unverified(format!(
                "heartRateData 是非规范 base64（{} 个字符，末位有多余比特），未解析",
                encoded.chars().count()
            )));
        }
        Err(error) => {
            return Some(PackedHeartRate::Invalid(format!(
                "heartRateData 不是合法 base64: {error}"
            )));
        }
    };
    if let Some(kind) = first_number(object, &["type"]).filter(|kind| *kind != 2.0) {
        return Some(PackedHeartRate::Unverified(format!(
            "heartRateData（type {kind}，{} 字节）的打包方式未验证，未解析",
            bytes.len()
        )));
    }
    let [reading] = bytes.as_slice() else {
        return Some(PackedHeartRate::Unverified(format!(
            "heartRateData 有 {} 字节，仅单字节读数已验证，未解析",
            bytes.len()
        )));
    };
    Some(PackedHeartRate::Reading(timestamp, f64::from(*reading)))
}

enum PackedHeartRate {
    Reading(DateTime<Utc>, f64),
    /// 形状认得出，编码还没有对照样本：报诊断跳过，不算看不懂。
    Unverified(String),
    /// 不是 base64：报文坏了。
    Invalid(String),
}

/// Zepp 运动摘要的数字 `type` → 规范运动名。
/// 1/6/9/223 已与 Zepp APP 真实记录逐一核对（跑步/健走/骑行/AI 活动）；
/// 8/10/14/23/92 来自社区参考实现；13/22/192 按本地记录动态特征
/// （步频/步幅/配速/心率）推断，新设备编码出现时可再校正。
pub(super) fn normalize_type_text(value: &str) -> String {
    if let Some(key) = crate::sport_catalog::text_alias(value) {
        return key.to_owned();
    }
    let normalized = value.trim().to_lowercase().replace([' ', '-'], "_");
    if normalized.is_empty() {
        "unknown".to_owned()
    } else {
        normalized
    }
}

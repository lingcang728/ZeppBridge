//! 归一化结果的写入（样本、日指标、睡眠、运动）（从 storage/mod.rs 按领域拆出，逻辑不变）。

use super::sleep_versions::same_sleep_sql;
use super::*;

#[derive(Debug, Clone)]
pub(super) struct StoredWorkoutType {
    pub(super) normalized_type: String,
    pub(super) type_source: String,
    pub(super) user_override: Option<String>,
    pub(super) zepp_type: Option<i32>,
    pub(super) conflict: Option<String>,
}

pub(super) fn type_evidence_rank(source: &str) -> u8 {
    match source {
        "numeric_mapped" | "unknown_code" => 3,
        "string_field" => 2,
        _ => 1,
    }
}

pub(super) fn merge_workout_type(
    existing: Option<StoredWorkoutType>,
    incoming: &Workout,
) -> StoredWorkoutType {
    let Some(existing) = existing else {
        return StoredWorkoutType {
            normalized_type: incoming.normalized_type.clone(),
            type_source: incoming.type_source.clone(),
            user_override: incoming.user_override.clone(),
            zepp_type: incoming.zepp_type,
            conflict: None,
        };
    };

    let old_rank = type_evidence_rank(&existing.type_source);
    let new_rank = type_evidence_rank(&incoming.type_source);
    let mut merged = if new_rank > old_rank {
        StoredWorkoutType {
            normalized_type: incoming.normalized_type.clone(),
            type_source: incoming.type_source.clone(),
            user_override: existing.user_override.clone(),
            zepp_type: incoming.zepp_type,
            conflict: existing.conflict.clone(),
        }
    } else if new_rank < old_rank {
        existing.clone()
    } else if new_rank == 3 && incoming.zepp_type == existing.zepp_type {
        // Same raw code, newer normalizer interpretation. This is what makes a
        // revision replay able to correct old rows without losing overrides.
        StoredWorkoutType {
            normalized_type: incoming.normalized_type.clone(),
            type_source: incoming.type_source.clone(),
            user_override: existing.user_override.clone(),
            zepp_type: incoming.zepp_type,
            conflict: existing.conflict.clone(),
        }
    } else if new_rank == 3 {
        // Two different numeric facts for one workout are a server conflict.
        // Pick the smaller code deterministically so request order cannot
        // change the result, and retain every observed code for diagnostics.
        let old_code = existing.zepp_type.unwrap_or(i32::MAX);
        let new_code = incoming.zepp_type.unwrap_or(i32::MAX);
        if new_code < old_code {
            StoredWorkoutType {
                normalized_type: incoming.normalized_type.clone(),
                type_source: incoming.type_source.clone(),
                user_override: existing.user_override.clone(),
                zepp_type: incoming.zepp_type,
                conflict: existing.conflict.clone(),
            }
        } else {
            existing.clone()
        }
    } else if incoming.normalized_type < existing.normalized_type {
        StoredWorkoutType {
            normalized_type: incoming.normalized_type.clone(),
            type_source: incoming.type_source.clone(),
            user_override: existing.user_override.clone(),
            zepp_type: incoming.zepp_type,
            conflict: existing.conflict.clone(),
        }
    } else {
        existing.clone()
    };

    if new_rank == 3 && old_rank == 3 && incoming.zepp_type != existing.zepp_type {
        let mut codes = BTreeSet::new();
        if let Some(raw) = existing.conflict.as_deref() {
            codes.extend(raw.split(',').filter_map(|value| value.parse::<i32>().ok()));
        }
        if let Some(code) = existing.zepp_type {
            codes.insert(code);
        }
        if let Some(code) = incoming.zepp_type {
            codes.insert(code);
        }
        merged.conflict = Some(
            codes
                .into_iter()
                .map(|code| code.to_string())
                .collect::<Vec<_>>()
                .join(","),
        );
    }
    merged.user_override = existing
        .user_override
        .or_else(|| incoming.user_override.clone());
    merged
}

impl Database {
    #[cfg(test)]
    pub fn insert_metric_sample(&self, sample: &MetricSample) -> Result<()> {
        self.insert_metric_sample_with_raw(sample, None)
    }

    /// 逐行写，一次归一化动辄几千行，所以语句走连接的缓存：同一句 SQL 只解析一次。
    pub fn insert_metric_sample_with_raw(
        &self,
        sample: &MetricSample,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        self.conn
            .prepare_cached(
                "INSERT INTO metric_samples
                (metric, timestamp, value, unit, source_scope, device_id, raw_record_id)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
             -- 本机删掉的样本（`body_entries::hide_weigh_in`）不再写回来。
             WHERE NOT EXISTS (SELECT 1 FROM metric_sample_hidden WHERE metric = ?1 AND timestamp = ?2)
             ON CONFLICT DO UPDATE SET
                value = excluded.value,
                source_scope = excluded.source_scope,
                raw_record_id = COALESCE(excluded.raw_record_id, metric_samples.raw_record_id)",
            )?
            .execute(params![
                sample.metric,
                sample.timestamp.to_rfc3339(),
                sample.value,
                sample.unit,
                sample.source_scope.as_str(),
                sample.device_id,
                raw_record_id,
            ])?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn insert_daily_metric(&self, metric: &DailyMetric) -> Result<()> {
        self.insert_daily_metric_with_raw(metric, None)
    }

    pub fn insert_daily_metric_with_raw(
        &self,
        metric: &DailyMetric,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        self.conn
            .prepare_cached(
                "INSERT INTO daily_metrics
                (date, metric, value, unit, source_scope, device_id, raw_record_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT DO UPDATE SET
                value = excluded.value,
                source_scope = excluded.source_scope,
                raw_record_id = COALESCE(excluded.raw_record_id, daily_metrics.raw_record_id)",
            )?
            .execute(params![
                metric.date,
                metric.metric,
                metric.value,
                metric.unit,
                metric.source_scope.as_str(),
                metric.device_id,
                raw_record_id,
            ])?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn insert_sleep_session(&self, sleep: &SleepSession) -> Result<()> {
        self.insert_sleep_session_with_raw(sleep, None)
    }

    pub fn insert_sleep_session_with_raw(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        let _ = self.insert_sleep_session_checked(sleep, raw_record_id)?;
        Ok(())
    }

    /// 落库一条睡眠，同时替换同通道下算同一次睡眠（`sleep_versions::same_sleep`）、
    /// 且不比自己新的旧行。
    ///
    /// 返回 `false` 表示本条跳过：用户给这晚选定了某一版，或者同一通道下已有更新鲜的报文
    /// 写下了同一次睡眠——避免旧窗口或归档报文按任意顺序重放时反向覆盖新结论。
    pub(super) fn insert_sleep_session_checked(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<bool> {
        if self.sleep_locked_to_version(sleep)?
            || self.sleep_superseded_by_newer(sleep, raw_record_id)?
        {
            return Ok(false);
        }
        self.write_sleep_row(sleep, raw_record_id)?;
        if sleep.sleep_id.starts_with("band:") {
            self.drop_superseded_band_sleep(sleep, raw_record_id)?;
        } else if sleep.sleep_id.starts_with("official:") {
            self.drop_superseded_official_sleep(sleep, raw_record_id)?;
        }
        Ok(true)
    }

    /// 只写这一行和它的阶段片，不管别的行。
    pub(super) fn write_sleep_row(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        let synced_at = sleep
            .synced_at
            .or_else(|| self.fetched_at_for_raw(raw_record_id))
            .unwrap_or_else(Utc::now);
        let (deep_minutes, deep_available) = stored_stage_minutes(sleep.deep_minutes);
        let (light_minutes, light_available) = stored_stage_minutes(sleep.light_minutes);
        let (rem_minutes, rem_available) = stored_stage_minutes(sleep.rem_minutes);
        let (awake_minutes, awake_available) = stored_stage_minutes(sleep.awake_minutes);
        self.conn.execute(
            "INSERT INTO sleep_sessions
                (sleep_id, start_time, end_time, score, duration_minutes,
                 deep_minutes, deep_available, light_minutes, light_available,
                 rem_minutes, rem_available, awake_minutes, awake_available,
                 source_scope, device_id, raw_record_id, synced_at, wake_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             ON CONFLICT(sleep_id) DO UPDATE SET
                start_time = excluded.start_time,
                end_time = excluded.end_time,
                score = excluded.score,
                duration_minutes = excluded.duration_minutes,
                deep_minutes = excluded.deep_minutes,
                deep_available = excluded.deep_available,
                light_minutes = excluded.light_minutes,
                light_available = excluded.light_available,
                rem_minutes = excluded.rem_minutes,
                rem_available = excluded.rem_available,
                awake_minutes = excluded.awake_minutes,
                awake_available = excluded.awake_available,
                wake_count = excluded.wake_count,
                source_scope = excluded.source_scope,
                device_id = excluded.device_id,
                raw_record_id = COALESCE(excluded.raw_record_id, sleep_sessions.raw_record_id),
                synced_at = COALESCE(sleep_sessions.synced_at, excluded.synced_at)",
            params![
                sleep.sleep_id,
                sleep.start_time.to_rfc3339(),
                sleep.end_time.to_rfc3339(),
                sleep.score,
                sleep.duration_minutes,
                deep_minutes,
                deep_available,
                light_minutes,
                light_available,
                rem_minutes,
                rem_available,
                awake_minutes,
                awake_available,
                sleep.source_scope.as_str(),
                sleep.device_id,
                raw_record_id,
                synced_at.to_rfc3339(),
                sleep.wake_count,
            ],
        )?;
        self.replace_sleep_stages(&sleep.sleep_id, &sleep.stages)
    }

    /// 同一通道下已有更新鲜的报文写下了同一次睡眠，旧报文不再反写。
    fn sleep_superseded_by_newer(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<bool> {
        let Some(raw_id) = raw_record_id else {
            return Ok(false);
        };
        let exists: bool = if sleep.sleep_id.starts_with("band:") {
            self.conn.query_row(
                &format!(
                    "SELECT EXISTS(
                    SELECT 1 FROM sleep_sessions s
                    WHERE s.sleep_id LIKE 'band:%'
                      AND COALESCE(s.device_id, '') = COALESCE(?1, '')
                      AND {}
                      AND s.raw_record_id IS NOT NULL
                      AND s.raw_record_id <> ?4
                      AND COALESCE((SELECT fetched_at FROM raw_records WHERE id = s.raw_record_id), '')
                          > COALESCE((SELECT fetched_at FROM raw_records WHERE id = ?4), '')
                 )",
                    same_sleep_sql("s.start_time", "s.end_time", "?2", "?3")
                ),
                params![
                    sleep.device_id,
                    sleep.start_time.to_rfc3339(),
                    sleep.end_time.to_rfc3339(),
                    raw_id,
                ],
                |row| row.get(0),
            )?
        } else if sleep.sleep_id.starts_with("official:") {
            self.conn.query_row(
                &format!(
                    "SELECT EXISTS(
                    SELECT 1 FROM sleep_sessions s
                    WHERE (s.provider = 'official' OR s.sleep_id LIKE 'official:%')
                      AND {}
                      AND s.raw_record_id IS NOT NULL
                      AND s.raw_record_id <> ?3
                      AND COALESCE((SELECT fetched_at FROM raw_records WHERE id = s.raw_record_id), '')
                          > COALESCE((SELECT fetched_at FROM raw_records WHERE id = ?3), '')
                 )",
                    same_sleep_sql("s.start_time", "s.end_time", "?1", "?2")
                ),
                params![
                    sleep.start_time.to_rfc3339(),
                    sleep.end_time.to_rfc3339(),
                    raw_id,
                ],
                |row| row.get(0),
            )?
        } else {
            false
        };
        Ok(exists)
    }

    /// 没有云端 id 的旧通道睡眠，id 由起止时刻拼成。用户在 App 里改了入睡 / 醒来，
    /// 新的一晚换了 id，旧的那条还留着，于是一晚两条。
    /// 新行入库后只删同一台设备、和它算同一次睡眠且不比它新的旧通道行；另一段睡眠保留。
    fn drop_superseded_band_sleep(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        self.conn.execute(
            &format!(
                "DELETE FROM sleep_sessions
              WHERE sleep_id LIKE 'band:%'
                AND sleep_id <> ?1
                AND COALESCE(device_id, '') = COALESCE(?2, '')
                AND {}
                AND (?5 IS NULL
                     OR raw_record_id IS NULL
                     OR raw_record_id = ?5
                     OR COALESCE((SELECT fetched_at FROM raw_records WHERE id = sleep_sessions.raw_record_id), '')
                        <= COALESCE((SELECT fetched_at FROM raw_records WHERE id = ?5), ''))",
                same_sleep_sql("start_time", "end_time", "?3", "?4")
            ),
            params![
                sleep.sleep_id,
                sleep.device_id,
                sleep.start_time.to_rfc3339(),
                sleep.end_time.to_rfc3339(),
                raw_record_id,
            ],
        )?;
        Ok(())
    }

    /// 官方睡眠的 id 按入睡秒数拼成。修改入睡/醒来时间或续睡延长时，新行与旧行算同一次睡眠，
    /// 替换掉不比它新的旧官方行；同一天出现另一段睡眠时，旧段保留。
    fn drop_superseded_official_sleep(
        &self,
        sleep: &SleepSession,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        self.conn.execute(
            &format!(
                "DELETE FROM sleep_sessions
              WHERE (provider = 'official' OR sleep_id LIKE 'official:%')
                AND sleep_id <> ?1
                AND {}
                AND (?4 IS NULL
                     OR raw_record_id IS NULL
                     OR raw_record_id = ?4
                     OR COALESCE((SELECT fetched_at FROM raw_records WHERE id = sleep_sessions.raw_record_id), '')
                        <= COALESCE((SELECT fetched_at FROM raw_records WHERE id = ?4), ''))",
                same_sleep_sql("start_time", "end_time", "?2", "?3")
            ),
            params![
                sleep.sleep_id,
                sleep.start_time.to_rfc3339(),
                sleep.end_time.to_rfc3339(),
                raw_record_id,
            ],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn insert_workout(&self, workout: &Workout) -> Result<()> {
        self.insert_workout_with_raw(workout, None)
    }

    pub fn insert_workout_with_raw(
        &self,
        workout: &Workout,
        raw_record_id: Option<i64>,
    ) -> Result<()> {
        let synced_at = workout
            .synced_at
            .or_else(|| self.fetched_at_for_raw(raw_record_id))
            .unwrap_or_else(Utc::now);
        let existing = self
            .conn
            .query_row(
                "SELECT workout_type, workout_type_source, workout_type_override,
                        zepp_type, workout_type_conflict
                 FROM workouts WHERE workout_id = ?1",
                [&workout.workout_id],
                |row| {
                    Ok(StoredWorkoutType {
                        normalized_type: row.get(0)?,
                        type_source: row.get(1)?,
                        user_override: row.get(2)?,
                        zepp_type: row.get(3)?,
                        conflict: row.get(4)?,
                    })
                },
            )
            .optional()?;
        let merged_type = merge_workout_type(existing, workout);
        self.conn.execute(
            "INSERT INTO workouts
                (workout_id, workout_type, start_time, end_time, distance_meters,
                 calories, avg_hr, max_hr, training_load, vo2max,
                 source_scope, device_id, raw_record_id, synced_at,
                 gps_available, sample_count, zepp_source, zepp_type,
                 workout_type_source, workout_type_override, workout_type_conflict,
                 min_hr, total_steps, moving_seconds, elevation_gain_m, elevation_loss_m,
                 max_altitude_m, min_altitude_m, training_effect, anaerobic_training_effect,
                 rpe, avg_cadence_spm, max_cadence_spm, avg_stride_cm, gear_id,
                 avg_cadence_rpm, max_cadence_rpm)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21,
                     ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37)
             ON CONFLICT(workout_id) DO UPDATE SET
                workout_type = excluded.workout_type,
                start_time = excluded.start_time,
                end_time = excluded.end_time,
                distance_meters = COALESCE(excluded.distance_meters, workouts.distance_meters),
                calories = COALESCE(excluded.calories, workouts.calories),
                avg_hr = COALESCE(excluded.avg_hr, workouts.avg_hr),
                max_hr = COALESCE(excluded.max_hr, workouts.max_hr),
                training_load = COALESCE(excluded.training_load, workouts.training_load),
                vo2max = COALESCE(excluded.vo2max, workouts.vo2max),
                source_scope = excluded.source_scope,
                device_id = excluded.device_id,
                raw_record_id = COALESCE(excluded.raw_record_id, workouts.raw_record_id),
                synced_at = COALESCE(workouts.synced_at, excluded.synced_at),
                gps_available = CASE
                    WHEN excluded.gps_available > workouts.gps_available THEN excluded.gps_available
                    ELSE workouts.gps_available
                END,
                sample_count = CASE
                    WHEN excluded.sample_count > workouts.sample_count THEN excluded.sample_count
                    ELSE workouts.sample_count
                END,
                zepp_source = COALESCE(excluded.zepp_source, workouts.zepp_source),
                zepp_type = excluded.zepp_type,
                workout_type_source = excluded.workout_type_source,
                workout_type_override = CASE
                    WHEN EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = excluded.workout_id)
                    THEN (SELECT s.type_override FROM workout_local_state s WHERE s.workout_id = excluded.workout_id)
                    ELSE COALESCE(workouts.workout_type_override, excluded.workout_type_override)
                END,
                workout_type_conflict = excluded.workout_type_conflict,
                -- 一律 COALESCE：补拉回来的摘要可能缺字段，缺的那次不该把上一次
                -- 已经拿到的值抹成 NULL。
                min_hr = COALESCE(excluded.min_hr, workouts.min_hr),
                total_steps = COALESCE(excluded.total_steps, workouts.total_steps),
                moving_seconds = COALESCE(excluded.moving_seconds, workouts.moving_seconds),
                elevation_gain_m = COALESCE(excluded.elevation_gain_m, workouts.elevation_gain_m),
                elevation_loss_m = COALESCE(excluded.elevation_loss_m, workouts.elevation_loss_m),
                max_altitude_m = COALESCE(excluded.max_altitude_m, workouts.max_altitude_m),
                min_altitude_m = COALESCE(excluded.min_altitude_m, workouts.min_altitude_m),
                training_effect = COALESCE(excluded.training_effect, workouts.training_effect),
                anaerobic_training_effect = COALESCE(
                    excluded.anaerobic_training_effect, workouts.anaerobic_training_effect),
                rpe = COALESCE(excluded.rpe, workouts.rpe),
                avg_cadence_spm = COALESCE(excluded.avg_cadence_spm, workouts.avg_cadence_spm),
                max_cadence_spm = COALESCE(excluded.max_cadence_spm, workouts.max_cadence_spm),
                avg_stride_cm = COALESCE(excluded.avg_stride_cm, workouts.avg_stride_cm),
                gear_id = COALESCE(excluded.gear_id, workouts.gear_id),
                avg_cadence_rpm = COALESCE(excluded.avg_cadence_rpm, workouts.avg_cadence_rpm),
                max_cadence_rpm = COALESCE(excluded.max_cadence_rpm, workouts.max_cadence_rpm)",
            params![
                workout.workout_id,
                merged_type.normalized_type,
                workout.start_time.to_rfc3339(),
                workout.end_time.to_rfc3339(),
                workout.distance_meters,
                workout.calories,
                workout.avg_hr,
                workout.max_hr,
                workout.training_load,
                workout.vo2max,
                workout.source_scope.as_str(),
                workout.device_id,
                raw_record_id,
                synced_at.to_rfc3339(),
                i64::from(workout.gps_available),
                workout.sample_count,
                workout.zepp_source,
                merged_type.zepp_type,
                merged_type.type_source,
                merged_type.user_override,
                merged_type.conflict,
                workout.min_hr,
                workout.total_steps,
                workout.moving_seconds,
                workout.elevation_gain_m,
                workout.elevation_loss_m,
                workout.max_altitude_m,
                workout.min_altitude_m,
                workout.training_effect,
                workout.anaerobic_training_effect,
                workout.rpe,
                workout.avg_cadence_spm,
                workout.max_cadence_spm,
                workout.avg_stride_cm,
                workout.gear_id,
                workout.avg_cadence_rpm,
                workout.max_cadence_rpm,
            ],
        )?;
        // 心率区间分布。整条替换而不是逐段 upsert：区间边界会随用户在表上的
        // 设定变化，段数也可能不同，留着上一次的段会拼出一个从未存在过的分布。
        // 空的 `hr_zones` 表示这次同步没带这项，不动已经存下来的。
        if !workout.hr_zones.is_empty() {
            self.conn.execute(
                "DELETE FROM workout_hr_zones WHERE workout_id = ?1",
                [&workout.workout_id],
            )?;
            let mut insert = self.conn.prepare_cached(
                "INSERT INTO workout_hr_zones
                    (workout_id, zone_index, upper_bound_bpm, seconds)
                 VALUES (?1, ?2, ?3, ?4)",
            )?;
            for zone in &workout.hr_zones {
                insert.execute(params![
                    workout.workout_id,
                    zone.index,
                    zone.upper_bound_bpm,
                    zone.seconds
                ])?;
            }
        }
        // 用户导入过修正 .fit 的运动：刚写进来的云端值记成原值，再盖回修正值（#140）。
        self.reapply_fit_override_summary(&workout.workout_id)?;
        self.refresh_workout_trim(&workout.workout_id)?;
        Ok(())
    }

    /// 历史摘要里的标题和泳池汇总。云端把标题清空了就跟着清空：标题是用户在 Zepp 里改的。
    pub(super) fn upsert_workout_history_extras(
        &self,
        workout_id: &str,
        extras: Option<&crate::normalizer::WorkoutHistoryExtras>,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE workouts SET sport_title = ?2, swim_summary_json = COALESCE(?3, swim_summary_json),
                 cloud_summary_json = ?4
             WHERE workout_id = ?1",
            params![
                workout_id,
                extras.and_then(|value| value.title.as_deref()),
                extras.and_then(|value| value.swim_json.as_deref()),
                extras.and_then(|value| value.cloud_json.as_deref()),
            ],
        )?;
        Ok(())
    }

    /// 明细里的备注（`memo.summary`）。明细每次重拉都带全量，空就是用户删掉了。
    pub(super) fn set_workout_memo(&self, workout_id: &str, memo: Option<&str>) -> Result<()> {
        self.conn.execute(
            "UPDATE workouts SET memo_summary = ?2 WHERE workout_id = ?1",
            params![workout_id, memo],
        )?;
        Ok(())
    }

    pub(super) fn upsert_workout_strength_summary(
        &self,
        workout_id: &str,
        summary: &crate::decoder::strength::HistoryStrengthSummary,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE workouts
             SET strength_total_sets = COALESCE(?2, strength_total_sets),
                 strength_total_reps = COALESCE(?3, strength_total_reps),
                 strength_rest_seconds = COALESCE(?4, strength_rest_seconds),
                 strength_groups_json = COALESCE(?5, strength_groups_json)
             WHERE workout_id = ?1",
            params![
                workout_id,
                summary.total_sets,
                summary.total_reps,
                summary.rest_seconds,
                summary.groups_json,
            ],
        )?;
        Ok(())
    }
}

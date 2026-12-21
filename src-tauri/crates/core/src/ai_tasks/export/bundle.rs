//! 组装任务包：提示词、任务文档、锚点运动（从 ai_tasks/export.rs 拆出，逻辑不变）。

use super::condense::CondensePlan;
use super::workout_extras::{climbs_json, comparison_json, strip_heart_rate};
use super::*;

impl Database {
    /// preview/prepare 共用的构造：覆盖事实、附件状态、警告、出仓文档。
    ///
    /// `attachments` 由调用方先 stat 好传进来——prepare 的 blocked 判定
    /// 和 bundle 用的是同一份附件状态，不再各 stat 一遍。
    pub(super) fn build_ai_task_bundle(
        &self,
        task: &AiTask,
        anchors: &[AnchorWorkout],
        attachments: Vec<AiTaskAttachmentStatus>,
    ) -> Result<AiTaskBundle> {
        // 每个 enabled 窗口类别取一遍数：同一份窗口结果先组装 coverage
        // 事实，再进 document 的 context 日行——两遍查询合并成一遍。
        let mut coverage = Vec::new();
        let mut sections: Vec<(AiTaskCategory, Vec<WindowGather>)> = Vec::new();
        for range in &task.categories {
            if !range.enabled || !range.category.is_windowed() {
                continue;
            }
            let windows = self.gather_category_windows(task, range, anchors)?;
            coverage.extend(window_coverage_rows(range.category, &windows));
            sections.push((range.category, windows));
        }
        let briefs: Vec<AiTaskWorkoutBrief> = anchors
            .iter()
            .map(|anchor| AiTaskWorkoutBrief {
                workout_id: anchor.workout.workout_id.clone(),
                workout_type: anchor.workout.effective_type.clone(),
                start_time: anchor.workout.start_time.to_rfc3339(),
                end_time: anchor.workout.end_time.to_rfc3339(),
                start_date: anchor.local_start_day.to_string(),
                distance_meters: anchor.workout.distance_meters,
                calories: anchor.workout.calories,
                avg_hr: anchor.workout.avg_hr,
                max_hr: anchor.workout.max_hr,
            })
            .collect();
        let warnings = task_warnings(task, &coverage, &attachments);
        let document =
            self.build_task_document(task, anchors, &coverage, &attachments, sections)?;
        Ok(AiTaskBundle {
            document,
            briefs,
            coverage,
            attachments,
            warnings,
        })
    }

    /// 提示词拼装：任务说明 + 分析方向（模板）+ 用户的问题 + 覆盖说明，各段可空。
    ///
    /// 任务说明放最前：没写问题、没选模板时，交出去的提示词也得自己说清楚
    /// 要 AI 做什么（以前只剩一句「不要推测缺失」，AI 只能反问）。用户在最终
    /// 提示词里手改过（`override_text`）就用手改的全文替换前三段，覆盖说明照旧追加。
    ///
    /// 模板是全局方向、问题是这次的侧重点，两者**并存**，不再二选一。
    /// 方向段优先用前端本地化好的 `parts.direction`；没传（CLI 等旧调用方）
    /// 时回落到模板自带的 `prompt_template` 中文兜底。后端不产文案。
    pub(super) fn assemble_task_prompt(
        &self,
        task: &AiTask,
        coverage_note: &str,
        parts: &AiTaskPromptParts<'_>,
    ) -> Result<String> {
        let join = |sections: &[String]| {
            sections
                .iter()
                .filter(|part| !part.is_empty())
                .cloned()
                .collect::<Vec<_>>()
                .join("\n\n")
        };
        if let Some(text) = parts
            .override_text
            .map(str::trim)
            .filter(|text| !text.is_empty())
        {
            return Ok(join(&[
                sanitize_export_text(text),
                coverage_note.trim().to_string(),
            ]));
        }
        let direction = match parts
            .direction
            .map(str::trim)
            .filter(|text| !text.is_empty())
        {
            Some(text) => text.to_string(),
            None => match task.template_id.as_deref() {
                Some(template_id) => self
                    .get_ai_task_template(template_id)?
                    .map(|template| template.prompt_template.trim().to_string())
                    .unwrap_or_default(),
                None => String::new(),
            },
        };
        // 用户自写文本（自己的 prompt / 用户模板的 prompt_template）出仓前
        // 先过路径清洗——这份文本会写进交给外部 AI 的 prompt.txt。
        let sections = [
            parts.brief.map(str::trim).unwrap_or_default().to_string(),
            sanitize_export_text(&direction),
            sanitize_export_text(task.prompt.trim()),
            coverage_note.trim().to_string(),
        ];
        Ok(join(&sections))
    }

    /// `health-context.json` 的完整文档。构造时就是干净的：字段逐个挑，
    /// `device_id`/路径/身份键从不在文档里出现。
    ///
    /// `sections` 是 build bundle 时已取好的各窗口类别数据——文档与
    /// coverage 共用同一遍查询结果，不再自己重查。
    pub(super) fn build_task_document(
        &self,
        task: &AiTask,
        anchors: &[AnchorWorkout],
        coverage: &[AiTaskCoverage],
        attachments: &[AiTaskAttachmentStatus],
        sections: Vec<(AiTaskCategory, Vec<WindowGather>)>,
    ) -> Result<Value> {
        let mut document = Map::new();
        document.insert("schema".into(), json!("zeppbridge.ai_task"));
        document.insert("schema_version".into(), json!(AI_TASK_SCHEMA_VERSION));
        document.insert("generated_at".into(), json!(Utc::now().to_rfc3339()));

        // task 元信息：prompt 不进 JSON——它在 prompt.txt / prompt_text 里。
        let mut task_meta = Map::new();
        task_meta.insert("id".into(), json!(effective_task_id(task)));
        task_meta.insert("title".into(), json!(task.title));
        task_meta.insert(
            "detail_level".into(),
            serde_json::to_value(task.detail_level)?,
        );
        task_meta.insert("template_id".into(), json!(task.template_id));
        task_meta.insert(
            "personal_note".into(),
            json!(sanitize_export_text(&task.personal_note)),
        );
        task_meta.insert(
            "include_precise_gps".into(),
            json!(task.include_precise_gps),
        );
        // 窗口锚点：`workouts` = 按每次运动开始日回溯；`today` = 没关联运动，
        // 分析的是截至今天的最近 N 天。
        task_meta.insert(
            "window_anchor".into(),
            json!(if anchors.is_empty() {
                "today"
            } else {
                "workouts"
            }),
        );
        document.insert("task".into(), Value::Object(task_meta));

        // 锚点运动：按 detail_level 决定深度。没开「运动」类别时锚点只用来定日期窗，
        // 连 id / 类型 / 开始日都不给：`workouts` 为空，
        // 日行的 `linked_workout_ids` 为空，覆盖行的 `workout_id` 抹成合并视图。
        let workouts_shared = task
            .categories
            .iter()
            .any(|range| range.category == AiTaskCategory::Workout && range.enabled);
        let mut workouts = Vec::with_capacity(anchors.len());
        if workouts_shared {
            for anchor in anchors {
                workouts.push(self.anchor_workout_json(&anchor.workout, task)?);
            }
        }
        document.insert("workouts".into(), Value::Array(workouts));

        // 上下文：每个 enabled 窗口类别一组按日条目，(category,date) 已去重。
        // 空窗类别（全空窗、无行）也会产出 `days: []` 一节——与旧实现一致。
        // 长范围：近的日子逐条，远的按周 / 月汇总（见 `condense.rs`）。
        let mut context = Vec::new();
        let mut aggregation = Vec::new();
        let mut plans: BTreeMap<AiTaskCategory, CondensePlan> = BTreeMap::new();
        for (category, gathers) in sections {
            let plan = CondensePlan::of(&gathers);
            let mut periods = plan.as_ref().map(CondensePlan::periods);
            let days = merge_window_gathers(category, gathers);
            let mut day_entries = Vec::with_capacity(days.len());
            for (date, acc) in days {
                if let (Some(plan), Some(periods)) = (&plan, &mut periods) {
                    if !plan.keeps(&date)
                        && periods.add(&date, &acc.metrics, &acc.sleeps, &acc.workouts)
                    {
                        continue;
                    }
                }
                let mut entry = Map::new();
                entry.insert("date".into(), json!(date));
                let linked: Vec<String> = if workouts_shared {
                    acc.linked.into_iter().collect()
                } else {
                    Vec::new()
                };
                entry.insert("linked_workout_ids".into(), json!(linked));
                if !acc.metrics.is_empty() {
                    entry.insert("metrics".into(), Value::Array(acc.metrics));
                }
                if !acc.sleeps.is_empty() {
                    entry.insert("sleeps".into(), Value::Array(acc.sleeps));
                }
                if !acc.workouts.is_empty() {
                    entry.insert("workouts".into(), Value::Array(acc.workouts));
                }
                day_entries.push(Value::Object(entry));
            }
            let mut section = Map::new();
            section.insert("category".into(), serde_json::to_value(category)?);
            section.insert("days".into(), Value::Array(day_entries));
            if let (Some(plan), Some(periods)) = (plan, periods) {
                section.insert("periods".into(), Value::Array(periods.into_json()));
                aggregation.push(plan.describe(category));
                plans.insert(category, plan);
            }
            context.push(Value::Object(section));
        }
        document.insert("context".into(), Value::Array(context));
        if !aggregation.is_empty() {
            document.insert("aggregation".into(), Value::Array(aggregation));
        }

        // 隐藏的小睡不在睡眠里，读的人要知道这段时间少了几段。
        let hidden = self
            .hidden_sleep_days()?
            .iter()
            .filter(|day| {
                coverage.iter().any(|row| {
                    row.category == AiTaskCategory::Sleep
                        && (&row.start_date..=&row.end_date).contains(day)
                })
            })
            .count();
        if hidden > 0 {
            document.insert(
                "local_edits".into(),
                json!({ "hidden_sleep_in_range": hidden }),
            );
        }

        if workouts_shared {
            document.insert("coverage".into(), serde_json::to_value(coverage)?);
        } else {
            document.insert(
                "coverage".into(),
                serde_json::to_value(coverage_without_anchors(coverage))?,
            );
        }
        if task.categories.iter().any(|r| {
            r.category == AiTaskCategory::Body
                && r.enabled
                && !r
                    .excluded_metrics
                    .iter()
                    .any(|name| name == crate::contract::FOOD_EXCLUSION)
        }) {
            let windows: Vec<_> = coverage
                .iter()
                .filter(|r| r.category == AiTaskCategory::Body)
                .collect();
            let food: Vec<_> = self
                .food_entries(1825)?
                .into_iter()
                .filter(|e| {
                    windows
                        .iter()
                        .any(|w| e.date >= w.start_date && e.date <= w.end_date)
                })
                .collect();
            if let Some(plan) = plans.get(&AiTaskCategory::Body) {
                let (recent, periods) = plan.food(food);
                if !recent.is_empty() {
                    document.insert("food".into(), Value::Array(recent));
                }
                if !periods.is_empty() {
                    document.insert("food_periods".into(), Value::Array(periods));
                }
            } else if !food.is_empty() {
                document.insert("food".into(), serde_json::to_value(food)?);
            }
        }
        if task
            .categories
            .iter()
            .any(|r| r.category == AiTaskCategory::Workout && r.enabled)
        {
            let mut comparisons = BTreeMap::new();
            for window in coverage
                .iter()
                .filter(|r| r.category == AiTaskCategory::Workout)
            {
                let from = NaiveDate::parse_from_str(&window.start_date, "%Y-%m-%d");
                let to = NaiveDate::parse_from_str(&window.end_date, "%Y-%m-%d");
                if let (Ok(from), Ok(to)) = (from, to) {
                    let rows = self.plan_adherence(from, to)?;
                    if rows.iter().any(|r| r.planned.is_some()) {
                        for row in rows.into_iter().filter(|r| r.verdict != "none") {
                            comparisons.insert(row.date.clone(), row);
                        }
                    }
                }
            }
            if !comparisons.is_empty() {
                if let Some(plan) = plans.get(&AiTaskCategory::Workout) {
                    let mut rows = Vec::with_capacity(comparisons.len());
                    for (date, row) in comparisons {
                        rows.push((date, row.verdict.to_owned(), serde_json::to_value(row)?));
                    }
                    let (recent, periods) = plan.adherence(rows);
                    if !recent.is_empty() {
                        document.insert("plan_adherence".into(), Value::Array(recent));
                    }
                    if !periods.is_empty() {
                        document.insert("plan_adherence_periods".into(), Value::Array(periods));
                    }
                } else {
                    document.insert(
                        "plan_adherence".into(),
                        serde_json::to_value(comparisons.into_values().collect::<Vec<_>>())?,
                    );
                }
            }
        }
        // 教练档案（批次 7）：用户确认过的长期事实，不是健康数据，不受类别开关管。
        let coach_notes: Vec<Value> = self
            .accepted_coach_notes()?
            .into_iter()
            .map(|note| {
                json!({
                    "text": note.text,
                    "source": note.source,
                    "source_name": note.source_name,
                    "since": note.decided_at.unwrap_or(note.created_at).chars().take(10).collect::<String>(),
                })
            })
            .collect();
        if !coach_notes.is_empty() {
            document.insert("coach_notes".into(), Value::Array(coach_notes));
        }
        // 履历（批次 7）：用户自己写的 PB / 伤病 / 比赛 / 跑鞋 / 纪元，和教练档案一样不受类别开关管。
        let journal = self.journal_for_ai()?;
        if !journal.is_empty() {
            document.insert("journal".into(), serde_json::to_value(&journal)?);
        }
        // 训练负荷急慢比（ACWR）：开了「训练」且未排除 training_load 时附上窗口内最新有效点，
        // 让 AI 直接拿到 7 天/28 天周均负荷与档位（light / steady / elevated / overload）。
        if let Some(training_range) = task
            .categories
            .iter()
            .find(|r| r.category == AiTaskCategory::Training && r.enabled)
        {
            let load_excluded = training_range
                .excluded_metrics
                .iter()
                .any(|m| m == "training_load");
            if !load_excluded {
                let mut latest_acwr: Option<crate::models::TrainingBalancePoint> = None;
                for window in coverage
                    .iter()
                    .filter(|r| r.category == AiTaskCategory::Training)
                {
                    if let (Ok(from), Ok(to)) = (
                        NaiveDate::parse_from_str(&window.start_date, "%Y-%m-%d"),
                        NaiveDate::parse_from_str(&window.end_date, "%Y-%m-%d"),
                    ) {
                        for point in self.training_load_balance(from, to)? {
                            if point.acute_chronic_ratio.is_some()
                                && latest_acwr
                                    .as_ref()
                                    .is_none_or(|prev| point.date >= prev.date)
                            {
                                latest_acwr = Some(point);
                            }
                        }
                    }
                }
                if let Some(point) = latest_acwr {
                    if let Some(acwr) = point.acute_chronic_ratio {
                        let chronic_weekly =
                            point.chronic_28d.map(|v| (v / 4.0 * 10.0).round() / 10.0);
                        document.insert(
                            "training_load_balance".into(),
                            json!({
                                "date": point.date,
                                "acute_7d": point.acute_7d,
                                "chronic_28d": point.chronic_28d,
                                "chronic_weekly": chronic_weekly,
                                "acwr": acwr,
                                "zone": crate::insight::signals::acwr_zone(acwr),
                            }),
                        );
                    }
                }
            }
        }
        if self.is_demo_library()? {
            document.insert("simulated_data".into(), json!(true));
        }

        // 附件只列出仓形态（display_name/kind/byte_len）。
        let public_refs: Vec<AiTaskAttachmentPublicRef> = task
            .attachments
            .iter()
            .map(AiTaskAttachmentPublicRef::from)
            .collect();
        let _ = attachments; // 状态已在 preview/prepare 结果里，文档只放 PublicRef。
        document.insert("attachments".into(), serde_json::to_value(public_refs)?);

        // 文档级单位表：锚点运动与睡眠条目的固定字段单位。指标的单位在
        // 每条 metric 条目上内联。
        let mut units = Map::new();
        for (field, unit) in [
            ("distance_meters", "m"),
            ("moving_seconds", "s"),
            ("calories", "kcal"),
            ("avg_hr", "bpm"),
            ("max_hr", "bpm"),
            ("min_hr", "bpm"),
            ("training_load", "load"),
            ("vo2max", "ml/kg/min"),
            ("training_effect", "score"),
            ("anaerobic_training_effect", "score"),
            ("rpe", "score"),
            ("total_steps", "步"),
            ("avg_cadence_spm", "spm"),
            ("max_cadence_spm", "spm"),
            ("avg_stride_cm", "cm"),
            ("avg_cadence_rpm", "rpm"),
            ("max_cadence_rpm", "rpm"),
            ("elevation_gain_m", "m"),
            ("elevation_loss_m", "m"),
            ("max_altitude_m", "m"),
            ("min_altitude_m", "m"),
            ("duration_minutes", "min"),
            ("deep_minutes", "min"),
            ("light_minutes", "min"),
            ("rem_minutes", "min"),
            ("awake_minutes", "min"),
            ("wake_count", "count"),
            ("sleep_avg_hr", "bpm"),
            ("sleep_hr_minutes", "min"),
            ("sleep_hr_nadir_bpm", "bpm"),
            ("sleep_hr_nadir_pct", "%"),
            ("aerobic_efficiency", "m/beat"),
            ("pace", "min/km"),
            ("speed", "m/s"),
            ("cadence", "spm"),
            ("power_watts", "W"),
            ("altitude_m", "m"),
            ("latitude", "deg"),
            ("longitude", "deg"),
        ] {
            units.insert(field.to_string(), json!(unit));
        }
        document.insert("units".into(), Value::Object(units));
        if task.categories.iter().any(|range| {
            range.enabled
                && matches!(
                    range.category,
                    AiTaskCategory::Sleep | AiTaskCategory::Recovery
                )
        }) {
            document.insert(
                "sleep_note".into(),
                json!(crate::contract::SLEEP_EXPORT_NOTE),
            );
        }

        Ok(Value::Object(document))
    }

    /// 锚点运动的出仓对象。从 [`Workout`] 逐字段挑——`device_id`、
    /// `synced_at`、`zepp_*` 这类内部列不带出去。只在开了「运动」类别时调用
    /// （没开时锚点一个字段都不出去，见 [`Self::build_task_document`]）。
    pub(super) fn anchor_workout_json(&self, workout: &Workout, task: &AiTask) -> Result<Value> {
        let excluded = task
            .categories
            .iter()
            .find(|range| range.category == AiTaskCategory::Workout && range.enabled)
            .map(|range| range.excluded_metrics.as_slice())
            .unwrap_or_default();
        let mut object = self.anchor_workout_full(workout, task)?;
        strip_excluded_workout_fields(&mut object, excluded);
        Ok(Value::Object(object))
    }

    fn anchor_workout_full(&self, workout: &Workout, task: &AiTask) -> Result<Map<String, Value>> {
        let mut object = Map::new();
        object.insert("workout_id".into(), json!(workout.workout_id));
        object.insert("workout_type".into(), json!(workout.effective_type));
        object.insert("start_time".into(), json!(workout.start_time.to_rfc3339()));
        object.insert("end_time".into(), json!(workout.end_time.to_rfc3339()));
        if let Some(value) = workout.distance_meters {
            object.insert("distance_meters".into(), json!(value));
        }
        if let Some(value) = workout.calories {
            object.insert("calories".into(), json!(value));
        }
        if let Some(value) = workout.avg_hr {
            object.insert("avg_hr".into(), json!(value));
        }
        if let Some(value) = workout.max_hr {
            object.insert("max_hr".into(), json!(value));
        }
        if let Some(trim) = self.workout_trim(&workout.workout_id)? {
            object.insert("local_trim".into(), trim.export_json());
        }

        if task.detail_level == AiTaskDetailLevel::Summary {
            return Ok(object);
        }

        // standard 起：完整汇总列。
        for (key, value) in [
            ("min_hr", workout.min_hr.map(|v| json!(v))),
            ("total_steps", workout.total_steps.map(|v| json!(v))),
            ("moving_seconds", workout.moving_seconds.map(|v| json!(v))),
            (
                "elevation_gain_m",
                workout.elevation_gain_m.map(|v| json!(v)),
            ),
            (
                "elevation_loss_m",
                workout.elevation_loss_m.map(|v| json!(v)),
            ),
            ("max_altitude_m", workout.max_altitude_m.map(|v| json!(v))),
            ("min_altitude_m", workout.min_altitude_m.map(|v| json!(v))),
            ("training_load", workout.training_load.map(|v| json!(v))),
            ("vo2max", workout.vo2max.map(|v| json!(v))),
            ("training_effect", workout.training_effect.map(|v| json!(v))),
            (
                "anaerobic_training_effect",
                workout.anaerobic_training_effect.map(|v| json!(v)),
            ),
            ("rpe", workout.rpe.map(|v| json!(v))),
            ("avg_cadence_spm", workout.avg_cadence_spm.map(|v| json!(v))),
            ("max_cadence_spm", workout.max_cadence_spm.map(|v| json!(v))),
            ("avg_stride_cm", workout.avg_stride_cm.map(|v| json!(v))),
            ("avg_cadence_rpm", workout.avg_cadence_rpm.map(|v| json!(v))),
            ("max_cadence_rpm", workout.max_cadence_rpm.map(|v| json!(v))),
        ] {
            if let Some(value) = value {
                object.insert(key.into(), value);
            }
        }
        if !workout.hr_zones.is_empty() {
            object.insert("hr_zones".into(), serde_json::to_value(&workout.hr_zones)?);
        }
        // 稳态长度跑步的原始有氧效率（米/每拍心跳，与训练状态页有氧效率图同一公式）。
        if crate::insight::analysis::sport_of(&workout.effective_type) == Some("run") {
            let moving = workout
                .moving_seconds
                .map(|v| v as f64)
                .unwrap_or_else(|| (workout.end_time - workout.start_time).num_seconds() as f64);
            if let (Some(dist), Some(hr)) = (workout.distance_meters, workout.avg_hr) {
                if let Some(ef) = crate::insight::signals::aerobic_efficiency_m_per_beat(
                    dist,
                    moving,
                    f64::from(hr),
                ) {
                    object.insert("aerobic_efficiency".into(), json!(ef));
                }
            }
        }
        // 用户自己打的 RPE / 酸痛（批次 7）；和手表的 `rpe` 分开。
        if let Some((rpe, soreness)) = self.workout_feel_map()?.remove(&workout.workout_id) {
            if let Some(rpe) = rpe {
                object.insert("user_rpe".into(), json!(rpe));
            }
            if !soreness.is_empty() {
                object.insert("soreness".into(), json!(soreness));
            }
        }
        object.insert("sample_count".into(), json!(workout.sample_count));
        object.insert("gps_available".into(), json!(workout.gps_available));
        object.insert("source_scope".into(), json!(workout.source_scope.as_str()));
        // 和最近同类跑步比的那几项、前后半程（运动页洞察卡那一份），爬升段（爬升卡那一份）。
        if let Some(comparison) = comparison_json(&self.workout_insight(&workout.workout_id)?)? {
            object.insert("comparison".into(), comparison);
        }
        let series = self.get_workout_series(&workout.workout_id)?;
        // 运动时的天气、Zepp 课表的课程名；间歇课的快段与恢复（详情页「快段与恢复」卡那一份），
        // 同一课程练过两次起再带历次（「同一课程」卡那一份）。
        let cloud = match &workout.cloud_summary {
            Some(cloud) => Some(cloud.clone()),
            None => self
                .get_workout_detail(&workout.workout_id)?
                .and_then(|detail| detail.cloud_summary),
        };
        if let Some(weather) = cloud.as_ref().and_then(|cloud| cloud.weather.as_ref()) {
            let mut value = serde_json::to_value(weather)?;
            if let Some(map) = value.as_object_mut() {
                if let Some(condition) = weather.condition() {
                    map.insert("condition".into(), json!(condition));
                }
                if let (Some(temp_c), Some(humidity_pct)) =
                    (weather.temperature_c, weather.humidity_pct)
                {
                    if let Some(dp) = crate::insight::signals::dew_point_c(temp_c, humidity_pct) {
                        map.insert("dew_point_c".into(), json!(dp));
                    }
                }
            }
            object.insert("weather".into(), value);
        }
        if let Some(title) = cloud
            .as_ref()
            .and_then(|cloud| cloud.course_title.as_deref())
        {
            object.insert("course_title".into(), json!(title));
            let history = self.course_history(&workout.workout_id, 20)?;
            if history.len() > 1 {
                object.insert("course_history".into(), serde_json::to_value(&history)?);
            }
        }
        if let Some(intervals) = &series.intervals {
            object.insert("intervals".into(), serde_json::to_value(intervals)?);
        }
        if let Some(climbs) = &series.climbs {
            object.insert("climbs".into(), climbs_json(climbs)?);
        }
        if let Some(strength) = &series.strength {
            object.insert("strength".into(), serde_json::to_value(strength)?);
        }

        if task.detail_level == AiTaskDetailLevel::Detailed {
            let mut series_json = Map::new();
            series_json.insert("samples".into(), serde_json::to_value(&series.samples)?);
            series_json.insert("pauses".into(), serde_json::to_value(&series.pauses)?);
            series_json.insert("splits".into(), serde_json::to_value(&series.splits)?);
            series_json.insert("laps".into(), serde_json::to_value(&series.laps)?);
            series_json.insert("summary".into(), serde_json::to_value(&series.summary)?);
            if task.include_precise_gps {
                series_json.insert("route".into(), serde_json::to_value(&series.route)?);
            }
            object.insert("series".into(), Value::Object(series_json));
        }
        Ok(object)
    }
}

/// 任务在「运动」类别里拖出去的字段，锚点运动也不带（R01 的导出一侧）。
/// 心率类字段被排除时，心率区间和逐点曲线里的心率一起去掉——从它们能算回
/// 平均 / 最高心率。
fn strip_excluded_workout_fields(object: &mut Map<String, Value>, excluded: &[String]) {
    for field in excluded {
        object.remove(field);
    }
    // 距离或运动用时不交出去时，依赖它们的裁剪前距离与有氧效率也不交。
    if excluded.iter().any(|field| field == "distance_meters") {
        object.remove("aerobic_efficiency");
        if let Some(trim) = object.get_mut("local_trim").and_then(Value::as_object_mut) {
            trim.remove("original_distance_meters");
        }
    }
    if excluded.iter().any(|field| field == "moving_seconds") {
        object.remove("aerobic_efficiency");
    }
    let calories_hidden = excluded.iter().any(|field| field == "calories");
    if calories_hidden {
        if let Some(sets) = object
            .get_mut("strength")
            .and_then(|s| s.get_mut("sets"))
            .and_then(Value::as_array_mut)
        {
            for set in sets {
                if let Some(set) = set.as_object_mut() {
                    set.remove("calories_kcal");
                }
            }
        }
    }
    let heart_rate_hidden = excluded
        .iter()
        .any(|field| matches!(field.as_str(), "avg_hr" | "max_hr" | "min_hr"));
    if !heart_rate_hidden {
        return;
    }
    object.remove("hr_zones");
    strip_heart_rate(object);
    // 每公里 / 每段的心率也能拼回整场平均心率。
    for key in ["splits", "laps"] {
        if let Some(rows) = object
            .get_mut("series")
            .and_then(|series| series.get_mut(key))
            .and_then(Value::as_array_mut)
        {
            for row in rows {
                if let Some(row) = row.as_object_mut() {
                    row.remove("avg_hr");
                    row.remove("max_hr");
                }
            }
        }
    }
    if let Some(sets) = object
        .get_mut("strength")
        .and_then(|s| s.get_mut("sets"))
        .and_then(Value::as_array_mut)
    {
        for set in sets {
            if let Some(set) = set.as_object_mut() {
                set.remove("avg_hr");
            }
        }
    }
    if let Some(samples) = object
        .get_mut("series")
        .and_then(|series| series.get_mut("samples"))
        .and_then(Value::as_array_mut)
    {
        for sample in samples {
            if let Some(sample) = sample.as_object_mut() {
                sample.remove("heart_rate");
            }
        }
    }
    if let Some(summary) = object
        .get_mut("series")
        .and_then(|series| series.get_mut("summary"))
        .and_then(Value::as_object_mut)
    {
        summary.retain(|key, _| !key.contains("hr") && !key.contains("heart"));
    }
}

/// 没开「运动」类别时导出的覆盖行：不带锚点运动 id。一个类别有多个锚点窗口时
/// 已有一行 `workout_id: null` 的合并视图，只留它；只有一个窗口时把那一行的 id 抹掉。
fn coverage_without_anchors(coverage: &[AiTaskCoverage]) -> Vec<AiTaskCoverage> {
    let merged: BTreeSet<AiTaskCategory> = coverage
        .iter()
        .filter(|row| row.workout_id.is_none())
        .map(|row| row.category)
        .collect();
    coverage
        .iter()
        .filter(|row| row.workout_id.is_none() || !merged.contains(&row.category))
        .map(|row| AiTaskCoverage {
            workout_id: None,
            ..row.clone()
        })
        .collect()
}

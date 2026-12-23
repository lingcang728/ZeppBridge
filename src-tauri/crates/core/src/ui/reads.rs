//! 界面的只读查询里，比「调一个 Database 方法」多一点的那几个：分页、合并、窗口换算。
//!
//! 桌面命令和网页版的分派（ui/mod.rs）都调这里，同一个页面在两边拿到同一份数。

use crate::decoder::strength_catalog::{
    catalog_cache_is_stale, read_catalog_cache, zepp_lang_for_locale, StrengthCatalogAction,
    StrengthCatalogCache,
};
use crate::insight::anomaly::MetricBaseline;
use crate::models::{error::Result, SleepSession, TrainingBalancePoint, Workout};
use crate::storage::body_entries::WeighIn;
use crate::storage::logbook::shoes::{ShoeSummary, UnknownGear};
use crate::storage::provenance::DataHealth;
use crate::storage::strength_actions::StrengthActionLocal;
use crate::storage::training_plan::{PlanDraft, PlanOverview};
use crate::storage::Database;
use crate::strength_progress::StrengthProgress;
use chrono::{Duration, Local, Utc};
use serde::Serialize;
use std::path::Path;

/// 一页记录，外加本机的总条数。
///
/// 总数是分页的另一半：没有它，界面只能说「显示了 500 条」，说不出「共
/// 2317 条」——而用户问的恰恰是「剩下的呢」（Reddit p6zxyo7）。
/// 写成两个具体类型而不是一个泛型 `Page<T>`：`#[tauri::command]` 生成的
/// 代码要对返回类型做类型推导，泛型参数在那里会退化成 never 类型，报出来的
/// 错误（`!: Deserialize` / never type fallback）完全指不到这里。
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SleepPage {
    pub items: Vec<SleepSession>,
    /// 本机库里的总条数，不受本次分页影响。
    pub total: i64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutPage {
    pub items: Vec<Workout>,
    pub total: i64,
}

/// 单页最多几条。
///
/// 它是**页大小的上限**，不是「这个应用最多让你看到多少条」。以前
/// `get_recent_*` 的 `clamp(1, 500)` 同时扮演了这两个角色：SQL 里没有
/// `OFFSET`，所以第 501 条之后的记录在应用里根本没有入口。
pub const MAX_PAGE_SIZE: usize = 500;

#[derive(Debug, Serialize)]
pub struct TrainingPlanState {
    #[serde(flatten)]
    pub overview: PlanOverview,
    pub drafts: Vec<PlanDraft>,
    pub ai_may_publish: bool,
}

pub fn sleep_page(db: &Database, limit: usize, offset: usize) -> Result<SleepPage> {
    Ok(SleepPage {
        items: db.sleep_sessions_page(limit.clamp(1, MAX_PAGE_SIZE), offset)?,
        total: db.count_sleep_sessions()?,
    })
}

pub fn workout_page(db: &Database, limit: usize, offset: usize) -> Result<WorkoutPage> {
    Ok(WorkoutPage {
        items: db.workouts_page(limit.clamp(1, MAX_PAGE_SIZE), offset)?,
        total: db.count_workouts()?,
    })
}

/// 这几项指标「比平时高 / 低」。用户排除的指标不参与比较（metric_prefs）。
pub fn metric_baselines(db: &Database, metrics: Vec<String>) -> Result<Vec<MetricBaseline>> {
    let excluded = db.excluded_metrics()?;
    let metrics: Vec<String> = metrics
        .into_iter()
        .filter(|metric| !excluded.contains(metric))
        .collect();
    db.metric_baselines(&metrics, Local::now().date_naive())
}

/// 急性（7 天）对慢性（28 天）训练负荷，窗口到今天为止。
pub fn training_balance(db: &Database, days: i64) -> Result<Vec<TrainingBalancePoint>> {
    let end = Local::now().date_naive();
    let start = end - Duration::days(days.clamp(1, 1825) - 1);
    db.training_load_balance(start, end)
}

pub fn training_plan_state(db: &Database) -> Result<TrainingPlanState> {
    Ok(TrainingPlanState {
        overview: db.plan_overview(Local::now().date_naive())?,
        drafts: db.open_plan_drafts()?,
        ai_may_publish: db.ai_may_publish_plans()?,
    })
}

#[derive(Debug, Serialize)]
pub struct StrengthOverview {
    pub progress: StrengthProgress,
    /// 用户存过的全部本地修正（含这段时间里没练到的动作）。
    pub locals: Vec<StrengthActionLocal>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StrengthCatalogResult {
    /// 实际用的 Zepp 语言码（`en_US`、`pt_BR`…）。
    pub lang: String,
    pub fetched_at: Option<String>,
    /// `fresh` = 缓存够新或刚拉到；`stale` = 拉不到、先用旧缓存；`unavailable` = 没有任何目录。
    pub status: String,
    pub actions: Vec<StrengthCatalogAction>,
}

/// 按界面语言取本机缓存的动作目录，不联网。
pub fn strength_catalog(data_dir: &Path, locale: &str) -> StrengthCatalogResult {
    let lang = zepp_lang_for_locale(locale);
    let cache = read_catalog_cache(data_dir, lang);
    let stale = catalog_cache_is_stale(cache.as_ref(), Utc::now());
    strength_catalog_result(lang, cache, stale)
}

pub fn strength_catalog_result(
    lang: &str,
    cache: Option<StrengthCatalogCache>,
    stale: bool,
) -> StrengthCatalogResult {
    match cache {
        Some(cache) => StrengthCatalogResult {
            lang: cache.lang,
            fetched_at: Some(cache.fetched_at),
            status: if stale { "stale" } else { "fresh" }.to_string(),
            actions: cache.actions,
        },
        None => StrengthCatalogResult {
            lang: lang.to_string(),
            fetched_at: None,
            status: "unavailable".to_string(),
            actions: Vec::new(),
        },
    }
}

pub fn strength_overview(db: &Database, days: Option<u32>) -> Result<StrengthOverview> {
    Ok(StrengthOverview {
        progress: db.strength_progress(days, Local::now().date_naive())?,
        locals: db.strength_action_locals()?,
    })
}

pub fn hidden_workout_page(db: &Database, limit: usize, offset: usize) -> Result<WorkoutPage> {
    Ok(WorkoutPage {
        items: db.hidden_workouts_page(limit.clamp(1, MAX_PAGE_SIZE), offset)?,
        total: db.count_hidden_workouts()?,
    })
}

#[derive(Debug, Serialize)]
pub struct ShoeOverview {
    pub shoes: Vec<ShoeSummary>,
    /// Zepp 里记过、还没登记的鞋编号。
    pub unknown_gear: Vec<UnknownGear>,
}

pub fn shoes_overview(db: &Database) -> Result<ShoeOverview> {
    let (shoes, unknown_gear) = db.shoe_overview()?;
    Ok(ShoeOverview {
        shoes,
        unknown_gear,
    })
}

/// 数据健康：默认看最近 90 天。
pub fn data_health(db: &Database, data_dir: &Path, window_days: Option<i64>) -> Result<DataHealth> {
    let database_bytes = std::fs::metadata(data_dir.join("zepp.db"))
        .map(|meta| meta.len())
        .unwrap_or(0);
    db.data_health(window_days.unwrap_or(90), database_bytes)
}

/// 最近几次称重；不给条数就是 30 次。
pub fn weigh_ins(db: &Database, limit: Option<usize>) -> Result<Vec<WeighIn>> {
    db.weigh_ins(limit.unwrap_or(30).clamp(1, MAX_PAGE_SIZE))
}

/// 同一课程最多回看几次。
pub const COURSE_SESSIONS: usize = 20;
/// 一次最多问几条记录的轮廓 / 分期条。
const MAX_IDS: usize = 500;

pub fn capped(mut ids: Vec<String>) -> Vec<String> {
    ids.truncate(MAX_IDS);
    ids
}

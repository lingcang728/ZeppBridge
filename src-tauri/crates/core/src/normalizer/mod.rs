use crate::models::{error::*, *};

use base64::{engine::general_purpose::STANDARD, Engine as _};

/// 打包读数（心率 `heartRateData`、呼吸率 `measurements`）的 base64：结尾的 `=` 补不补都收。
/// 有的区域服务器把补齐省掉（单字节读数发成 `Xg` 而不是 `Xg==`），严格解码会让整条流失败（#186）。
const PADDING_OPTIONAL: base64::engine::GeneralPurpose = base64::engine::GeneralPurpose::new(
    &base64::alphabet::STANDARD,
    base64::engine::GeneralPurposeConfig::new()
        .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent),
);

/// 同上，再放过末位多余的比特。只用来认出「字符合法但不是规范编码」，不拿它解出的值当读数。
const PADDING_OPTIONAL_TRAILING_BITS: base64::engine::GeneralPurpose =
    base64::engine::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::GeneralPurposeConfig::new()
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent)
            .with_decode_allow_trailing_bits(true),
    );

use chrono::{DateTime, Datelike, Duration, NaiveDate, Utc};

use serde_json::{Map, Value};

use std::collections::BTreeMap;

mod band;
mod band_items;
mod blood_pressure;
mod change_marks;
mod device;
mod food;
mod metrics;
mod official;
mod parse;
#[cfg(test)]
mod tests;
mod wellness;

/// 体重 / 体成分里这个指标的单位和可信范围（手动录入按它校验）。
pub fn body_metric_spec(metric: &str) -> Option<(&'static str, (f64, f64))> {
    wellness::BODY_METRICS
        .iter()
        .find(|spec| spec.metric == metric)
        .map(|spec| (spec.unit, spec.range))
}

use band_items::*;
use blood_pressure::*;
pub use change_marks::WorkoutChangeMark;
use device::*;
use food::*;
pub use food::{FoodBucket, FoodRecord, FOOD_INTAKE_METRICS};
use metrics::*;
pub use official::{
    normalize_official_body_comp, official_metric_allowed, official_stage_anchor,
    official_workout_type, OfficialBodyCompField, OfficialSleep, OFFICIAL_FORBIDDEN_METRICS,
};
pub use parse::payload_is_explicitly_empty;
pub(crate) use parse::DATA_ARRAY_KEYS;
use parse::*;
pub use wellness::*;

/// Normalization output with diagnostics and an explicit capability state.
/// The compatibility helpers below return only `records`, but never turn an
/// empty or unrecognised response into a successful empty result.
#[derive(Debug, Clone)]
pub struct NormalizedBatch<T> {
    pub records: Vec<T>,
    pub diagnostics: Vec<String>,
    pub capability: CapabilityStatus,
}

#[derive(Debug, Clone)]
pub struct BandNormalizedData {
    pub sleep_sessions: Vec<SleepSession>,
    pub heart_rate_samples: Vec<MetricSample>,
    pub daily_metrics: Vec<DailyMetric>,
    pub diagnostics: Vec<String>,
    pub capability: CapabilityStatus,
}

impl<T> NormalizedBatch<T> {
    fn into_result(self, stream: &str) -> Result<Vec<T>> {
        let NormalizedBatch {
            records,
            diagnostics,
            capability,
        } = self;
        let _capability = capability;
        if records.is_empty() {
            let detail = if diagnostics.is_empty() {
                "响应没有可识别记录".to_owned()
            } else {
                diagnostics.join("; ")
            };
            return Err(ZeppBridgeError::DataUnavailable(format!(
                "{stream}: {detail}"
            )));
        }
        Ok(records)
    }
}

/// 运动历史摘要里除了常规字段之外的几样：运动自己的标题、泳池游泳的整场汇总、功率 / 上下坡 / 课程 / 个人纪录（JSON）。
#[derive(Debug, Clone, Default, PartialEq)]
pub struct WorkoutHistoryExtras {
    pub title: Option<String>,
    pub swim_json: Option<String>,
    /// `decoder::workout_cloud_summary::WorkoutCloudSummary` 的 JSON。
    pub cloud_json: Option<String>,
}

pub struct Normalizer;

//! 只读读取契约。
//!
//! GUI、Local API、CLI 和 MCP 是同一份数据的四个出口。四个出口各自解释一遍
//! 「这个数字是什么单位」「没采到怎么表示」，迟早会给出四种说法，而用户和
//! 外部模型没有办法判断哪一种是对的。所以单位、时区、来源和缺失值的定义只
//! 写在这里一份，四个适配层都从这里取。
//!
//! 这份契约是对外承诺的一部分：改动它等于改动外部工具看到的语义，
//! 应当当作破坏性变更处理。

/// 契约版本。字段含义变了就要 bump；只是新增可选字段不需要。
pub const CONTRACT_VERSION: &str = "1";

/// 一次增量同步往回拉多少天。
///
/// 放在契约里而不是散在代码里，是因为它同时出现在三个地方：后端真正请求的
/// 窗口、界面上那句「正在同步最近 N 天」、以及两份架构文档。它从 7 改成 30
/// 之后，只有后端跟着改了，界面和文档还写着 7——用户看到的数字和程序做的
/// 事不是一回事，而这种漂移不会让任何测试变红。
///
/// **改这个值 = 改契约。** 界面从 `AppStatus.incremental_sync_days` 读它，
/// 不许再在前端写死一个数字。
pub const INCREMENTAL_SYNC_DAYS: i64 = 30;

/// 静默的定时自动同步只重拉最近这么多天。
///
/// 自动同步每 15 分钟一次；每次都把 30 天整窗重拉一遍，是每次八九十个请求、
/// 一天近万次——对一个非官方接口来说既浪费又招限流，而其中 27 天几乎总是原样
/// 回来。手表晚几天才同步上云的数据，由下面这条「每天至少一次整窗」兜住。
///
/// 手动同步、启动同步、托盘同步和 CLI 仍然是整窗。界面同样从 `AppStatus` 读它。
pub const QUICK_SYNC_DAYS: i64 = 3;

/// 距上一次**成功的**整窗同步超过这么多小时，定时同步就照旧整窗拉一次。
pub const FULL_WINDOW_REFRESH_HOURS: i64 = 24;

/// 已有明细的运动，开始时间在最近这么多天内、云端列表显示改过的，同步时重拉那一场明细。
pub const DETAIL_REFRESH_DAYS: i64 = 30;

/// 一轮同步最多重拉几场改过的明细，剩下的留给后面几轮。
pub const DETAIL_REFRESH_PER_SYNC: usize = 5;

/// 同一天的小睡阶段片间隔不超过这么久算同一段。
pub const NAP_GAP_SECONDS: i64 = 300;

/// 云端改了一晚睡眠，起点、终点或时长差到这么多分钟，才留下改之前的那版。
pub const SLEEP_VERSION_CHANGE_MINUTES: i64 = 60;

/// 醒来这么多分钟之后取到的才算一晚睡完；睡到一半同步到的不留版本。
pub const SLEEP_SETTLED_MINUTES: i64 = 60;

/// 交给 AI 的范围超过这么多天：近的逐条，远的按周汇总。
pub const AI_TASK_WEEKLY_OVER_DAYS: i64 = 120;
/// 超过这么多天：远的改按月汇总。
pub const AI_TASK_MONTHLY_OVER_DAYS: i64 = 730;
/// 汇总时每个窗口的最后这么多天仍然逐条。
pub const AI_TASK_DETAIL_DAYS: i64 = 14;

/// 裁剪运动以后至少要剩多少秒。
pub const TRIM_MIN_SECONDS: i64 = 60;

/// 时间的表达方式。
pub const TIME_CONVENTION: &str = "所有时间戳都是 RFC 3339，带时区偏移。云端拉取时间（synced_at / fetched_at）与健康样本发生时间（start_time / timestamp）是两件事，任何情况下都不会互相替代。";

/// 缺失值的表达方式。这是本项目最重要的一条对外承诺。
pub const MISSING_VALUE_CONVENTION: &str = "没有采样就是缺失：字段为 null 或整段不存在。任何情况下都不会用 0、上一个值或估算值填空。一条曲线的点数少于时间跨度，说明那几天确实没有数据，不是丢了。";

/// 来源的表达方式。
pub const SOURCE_CONVENTION: &str = "source_scope 说明这条记录来自哪一层：device 是某块表上报的，user_fused 是 Zepp 云端跨设备合成的，unknown 是无法判断的——unknown 不会被归并进 device。";

/// 隐私边界。CLI `--help` 与 MCP 的服务器说明都用这一段。
pub const PRIVACY_NOTE: &str =
    "只读本机 SQLite，不联网、不监听端口、不返回凭据或本机绝对路径。数据全部留在本机。";

/// 普通导出和 AI 导出共用的睡眠字段说明。
pub const SLEEP_EXPORT_NOTE: &str = concat!(
    "Sleep date is the system-local wake day (end_time). Daily sleep_hrv (ms) and ",
    "sleep_rhr (resting HR, bpm) use the readiness report's local day. Check time zones when travelling. ",
    "sleep_avg_hr (bpm) is calculated locally from measured minutes in [start_time, end_time), ",
    "including brief awakenings. sleep_hr_minutes counts those minutes. Gaps are not filled. ",
    "This mean can differ from the Zepp app."
);

/// 一条指标的对外定义。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MetricContract {
    pub metric: &'static str,
    pub unit: &'static str,
    pub description: &'static str,
}

/// `zeppbridge-cli contract` 打印的那份 JSON。CLI 和推送（PA 的 `contract.json`）
/// 都用它，免得两边各拼一份。
pub fn contract_json() -> serde_json::Value {
    serde_json::json!({
        "contractVersion": CONTRACT_VERSION,
        "time": TIME_CONVENTION,
        "sleep": SLEEP_EXPORT_NOTE,
        "missingValues": MISSING_VALUE_CONVENTION,
        "source": SOURCE_CONVENTION,
        "privacy": PRIVACY_NOTE,
        "metrics": METRICS.iter().map(|item| serde_json::json!({
            "metric": item.metric,
            "unit": item.unit,
            "description": item.description,
        })).collect::<Vec<_>>(),
    })
}

/// 可以按天取序列的指标。
///
/// 单位一律用机器可读的短串（`bpm`、`ml/kg/min`），中文说明单独放在
/// `description`，这样 MCP schema 里的单位不会因为语言而变。
pub const METRICS: [MetricContract; 44] = [
    MetricContract {
        metric: "blood_pressure_systolic",
        unit: "mmHg",
        description: "收缩压，候选接口的明确数值字段；实际测量账号尚待核对",
    },
    MetricContract {
        metric: "blood_pressure_diastolic",
        unit: "mmHg",
        description: "舒张压，与收缩压成对保存，保留测量时间",
    },
    MetricContract {
        metric: "blood_pressure_pulse",
        unit: "bpm",
        description: "血压测量时的脉搏；缺失则不写，不混入全天心率",
    },
    // 体重与体成分。来自 `/users/{id}/members/-1/weightRecords`，
    // 不是事件面——见 `ZeppConnector::fetch_weight_records`。
    MetricContract {
        metric: "weight",
        unit: "kg",
        description: "体重，每次称重一条，不按日聚合",
    },
    MetricContract {
        metric: "bmi",
        unit: "kg/m2",
        description: "身体质量指数，随体重一起由云端给出",
    },
    MetricContract {
        metric: "height",
        unit: "cm",
        description: "身高。资料值而非当次测量，随每条称重记录回传",
    },
    MetricContract {
        metric: "body_fat_rate",
        unit: "%",
        description: "体脂率。需要体脂秤；字段名尚未在真实秤上核对过，超出合理区间的读数会被丢弃",
    },
    MetricContract {
        metric: "body_water_rate",
        unit: "%",
        description: "体水分率。同上",
    },
    MetricContract {
        metric: "muscle_mass",
        unit: "kg",
        description: "肌肉量。同上",
    },
    MetricContract {
        metric: "bone_mass",
        unit: "kg",
        description: "骨量。同上",
    },
    MetricContract {
        metric: "protein_rate",
        unit: "%",
        description: "蛋白质率。同上",
    },
    MetricContract {
        metric: "visceral_fat",
        unit: "grade",
        description: "内脏脂肪等级，不是百分比。同上",
    },
    MetricContract {
        metric: "bmr",
        unit: "kcal/day",
        description: "基础代谢率（静息消耗），体脂秤按体成分估算。同上。交给 AI 时勾日常活动也会带上；没有秤就没有，不从总消耗或活动消耗推算",
    },
    MetricContract {
        metric: "body_balance_score",
        unit: "score",
        description: "身体平衡评分，0-100，单脚测量时由秤给出",
    },
    // 饮食记录。来自 `/v2/users/me/events?eventType=Food`（无 subType）。
    // 字段名尚未在真实饮食数据上核对过，超出合理区间的读数会被丢弃。
    MetricContract {
        metric: "intake_calories",
        unit: "kcal",
        description: "当日饮食摄入热量。需要 Zepp 应用的饮食记录功能（中国大陆版没有）",
    },
    MetricContract {
        metric: "intake_protein_g",
        unit: "g",
        description: "当日蛋白质摄入。同上",
    },
    MetricContract {
        metric: "intake_fat_g",
        unit: "g",
        description: "当日脂肪摄入。同上",
    },
    MetricContract {
        metric: "intake_carbs_g",
        unit: "g",
        description: "当日碳水摄入。同上",
    },
    MetricContract {
        metric: "readiness",
        unit: "score",
        description: "综合准备度评分",
    },
    MetricContract {
        metric: "physical_readiness",
        unit: "score",
        description: "身体准备度评分",
    },
    MetricContract {
        metric: "mental_readiness",
        unit: "score",
        description: "精神准备度评分",
    },
    MetricContract {
        metric: "hybrid_charge",
        unit: "score",
        description: "综合能量评分",
    },
    MetricContract {
        metric: "physical_charge",
        unit: "score",
        description: "身体能量评分",
    },
    MetricContract {
        metric: "mental_charge",
        unit: "score",
        description: "精神能量评分",
    },
    MetricContract {
        metric: "stress",
        unit: "score",
        description: "压力评分，带当日实测最小/最大值",
    },
    MetricContract {
        metric: "respiratory_rate",
        unit: "breaths/min",
        description: "呼吸率，带当日实测最小/最大值",
    },
    MetricContract {
        metric: "sleep_hrv",
        unit: "ms",
        description: "准备度报文的 sleepHRV，按报文本地日归属。缺失时留空，不用其他 HRV 算法补值",
    },
    MetricContract {
        metric: "skin_temp_deviation",
        unit: "°C",
        description: "准备度报文的 skinTempCalibrated ÷ 100：夜间皮温相对个人基线的偏移（+0.24 = 比平时高 0.24 °C），不是体温；没测到的日子留空",
    },
    MetricContract {
        metric: "sleep_rhr",
        unit: "bpm",
        description: "准备度报文的 sleepRHR，按报文本地日归属。它是静息心率，整夜实测分钟均值见睡眠会话的 sleep_avg_hr",
    },
    MetricContract {
        metric: "resting_hr",
        unit: "bpm",
        // #158：AI 把它当成了「睡眠心率」。它是手环睡眠汇总里的 rhr 字段，
        // 和睡眠区间的平均心率不是一回事，两者数值相等也不说明是同一个量。
        description: "静息心率：有准备度的日子取准备度里的 sleepRHR（Zepp App 与手表显示的值，source_scope 为 user_fused），否则取手环睡眠汇总的 rhr 字段（device）；都不是睡眠期间的平均心率；图表序列里两者都没有的日子用手表自报的静息心率（device_resting_hr）补上",
    },
    MetricContract {
        metric: "spo2_odi",
        unit: "events/h",
        description: "夜间血氧下降指数",
    },
    MetricContract {
        metric: "spo2_night_score",
        unit: "score",
        description: "夜间血氧评分",
    },
    MetricContract {
        metric: "spo2_measured_minutes",
        unit: "min",
        description: "夜间血氧实测时长",
    },
    MetricContract {
        metric: "spo2",
        unit: "%",
        description: "血氧饱和度单次读数，按天折叠",
    },
    MetricContract {
        metric: "training_load",
        unit: "load",
        description: "训练负荷",
    },
    MetricContract {
        metric: "vo2max",
        unit: "ml/kg/min",
        description: "最大摄氧量",
    },
    MetricContract {
        metric: "lactate_threshold_hr",
        unit: "bpm",
        description: "乳酸阈心率",
    },
    MetricContract {
        metric: "lactate_threshold_pace",
        unit: "s/km",
        description: "乳酸阈配速",
    },
    MetricContract {
        metric: "pai_daily",
        unit: "pai",
        description: "当日 PAI",
    },
    MetricContract {
        metric: "pai_low_zone",
        unit: "pai",
        description: "低强度区间 PAI",
    },
    MetricContract {
        metric: "pai_medium_zone",
        unit: "pai",
        description: "中强度区间 PAI",
    },
    MetricContract {
        metric: "pai_high_zone",
        unit: "pai",
        description: "高强度区间 PAI",
    },
    MetricContract {
        metric: "pai_total",
        unit: "pai",
        description: "七日 PAI 总量",
    },
    MetricContract {
        metric: "sleep_score",
        unit: "score",
        description: "睡眠评分",
    },
];

/// 指标名列表，供 MCP schema 的 enum 使用。
/// 「健康日」的今天：按设备的时区（同步时从设备信息里记下的 IANA 名）算；不知道设备
/// 时区、或者名字认不出来时，退回这台电脑的本地时区——不退回 UTC。
///
/// 日度指标（`daily_metrics.date`）是设备本地日。以前「今日步数」拿电脑本地日去比：
/// 电脑和手表不在同一个时区时（出差、远程桌面），午夜前后今日步数是空的或是昨天的。
pub fn health_today(
    device_time_zone: Option<&str>,
    now: chrono::DateTime<chrono::Utc>,
) -> chrono::NaiveDate {
    if let Some(name) = device_time_zone
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        if let (Ok(zone), Ok(timestamp)) = (
            jiff::tz::TimeZone::get(name),
            jiff::Timestamp::from_second(now.timestamp()),
        ) {
            if let Ok(date) = chrono::NaiveDate::parse_from_str(
                &timestamp.to_zoned(zone).date().to_string(),
                "%Y-%m-%d",
            ) {
                return date;
            }
        }
    }
    now.with_timezone(&chrono::Local).date_naive()
}

pub fn metric_names() -> Vec<&'static str> {
    METRICS.iter().map(|item| item.metric).collect()
}

/// 任务「身体」类的 `excluded_metrics` 里写它，就是这次不交饮食：逐条记录和按天的摄入合计都不出去。
pub const FOOD_EXCLUSION: &str = "food";

/// 按天的摄入合计。
pub const FOOD_INTAKE_METRICS: [&str; 4] = [
    "intake_calories",
    "intake_protein_g",
    "intake_fat_g",
    "intake_carbs_g",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_metric_in_the_contract_is_uniquely_named() {
        let mut names = metric_names();
        let total = names.len();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), total, "契约里不能有重名指标");
    }

    #[test]
    fn the_missing_value_promise_stays_explicit() {
        // 这条承诺是产品硬约束，不是文案。改掉它等于改变对外语义，
        // 应当是一次有意的破坏性变更，而不是顺手改一句话。
        assert!(MISSING_VALUE_CONVENTION.contains("不会用 0"));
        assert!(!PRIVACY_NOTE.is_empty());
    }
}

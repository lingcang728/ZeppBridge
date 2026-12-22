//! 身体年龄用到的全部公开数字：曲线、同龄常模、重叠系数。每一项写明人群、量法、单位和出处；
//! 完整的核对表（连同没有采用的研究）在 `docs/reference/body-age.md`。
//!
//! 改任何一个数都要同时推 [`MODEL_VERSION`]：同一个人换了数字，要说得清是算法变了还是习惯变了。

use super::Sex;

pub const MODEL_VERSION: &str = "age-cube-1";

/// Gompertz 斜率：人群全因死亡率每长一岁上升 e^b 倍。Levine 2018（doi 10.18632/aging.101414）补充材料 1。
pub const GOMPERTZ_B: f64 = 0.090_165;

/// 出数的年龄范围：同龄常模（FRIEND）只覆盖 20–79 岁，之外不外推。
pub const AGE_RANGE: (f64, f64) = (20.0, 80.0);

/// 对数风险比之和的上下限（≈ ±10.2 岁）。
pub const L_MIN: f64 = -0.916_290_731_874_155; // ln 0.4
pub const L_MAX: f64 = 0.916_290_731_874_155; // ln 2.5

pub const WINDOWS: [u32; 3] = [30, 90, 180];
pub const DEFAULT_WINDOW: u32 = 180;
/// 覆盖率满分要占窗口的多大比例。
pub const FULL_COVERAGE_SHARE: f64 = 0.5;
/// 少于这么多个有效日就不计这一项。
pub const MIN_DAYS: u32 = 14;
/// 有效日：当天心率样本盖住至少 10 小时（加速度计研究的通行标准），按半小时一格数。
pub const VALID_DAY_SLOTS: usize = 20;
pub const MIN_FACTORS: usize = 3;
pub const MIN_COMPLETENESS: f64 = 0.4;
pub const HIGH_COMPLETENESS: f64 = 0.85;
pub const MEDIUM_COMPLETENESS: f64 = 0.6;

/// 最大摄氧量：90 天内的读数算满分，之后线性降到 180 天为 0。
pub const VO2MAX_FRESH_DAYS: i64 = 90;
pub const VO2MAX_STALE_DAYS: i64 = 180;

/// 重叠系数 k。步数和有氧分钟量的是同一批活动，没有找到可引用的互调研究，各取一半是**假设**；
/// 最大摄氧量与其余几项的重叠同样没有现成数字，取 0.75 是**假设**。
/// 静息心率 0.75：Jensen 2013（PMC3664385）里再调整体能之后，lnHR 缩到原来的 0.67–0.85。
/// 其余是 1：那几篇的 HR 已经对体力活动调整过。
pub const K_STEPS: f64 = 0.5;
pub const K_AEROBIC: f64 = 0.5;
pub const K_VIGOROUS: f64 = 1.0;
pub const K_STRENGTH: f64 = 1.0;
pub const K_VO2MAX: f64 = 0.75;
pub const K_RESTING_HR: f64 = 0.75;
pub const K_SLEEP: f64 = 1.0;

/// (x, 数值) 折线，两端取平，不外推。
pub fn interpolate(nodes: &[(f64, f64)], x: f64) -> f64 {
    let (first, last) = (nodes[0], nodes[nodes.len() - 1]);
    if x <= first.0 {
        return first.1;
    }
    if x >= last.0 {
        return last.1;
    }
    let next = nodes.iter().position(|node| node.0 >= x).unwrap_or(0);
    let (a, b) = (nodes[next - 1], nodes[next]);
    a.1 + (b.1 - a.1) * (x - a.0) / (b.0 - a.0)
}

/// HR 节点之间按 lnHR 插值。
fn ln_hr(nodes: &[(f64, f64)], x: f64) -> f64 {
    let (first, last) = (nodes[0], nodes[nodes.len() - 1]);
    if x <= first.0 {
        return first.1.ln();
    }
    if x >= last.0 {
        return last.1.ln();
    }
    let next = nodes.iter().position(|node| node.0 >= x).unwrap_or(0);
    let (a, b) = (nodes[next - 1], nodes[next]);
    a.1.ln() + (b.1.ln() - a.1.ln()) * (x - a.0) / (b.0 - a.0)
}

/// 95% 置信区间 → lnHR 的相对标准误：离常模越远，绝对误差越大。
fn relative_se(hr: f64, low: f64, high: f64) -> f64 {
    ((high.ln() - low.ln()) / 3.92 / hr.ln()).abs()
}

/* ------------------------------ 步数 ------------------------------ */

/// Paluch 2022（PMC9289978）：15 个队列 47,471 人，设备计步，全因死亡。图 3 分年龄样条读点。
/// 60 岁以下的曲线在约 9,000 步见底，之后的轻微回升作者读作平台，这里取平。
const STEPS_UNDER_60: [(f64, f64); 9] = [
    (1500.0, 2.283),
    (2000.0, 2.037),
    (3000.0, 1.617),
    (4000.0, 1.284),
    (5000.0, 1.016),
    (6000.0, 0.803),
    (7000.0, 0.653),
    (8000.0, 0.565),
    (9000.0, 0.541),
];
const STEPS_OVER_60: [(f64, f64); 14] = [
    (1000.0, 1.626),
    (1500.0, 1.435),
    (2000.0, 1.267),
    (3000.0, 0.995),
    (4000.0, 0.785),
    (5000.0, 0.625),
    (6000.0, 0.538),
    (7000.0, 0.494),
    (8000.0, 0.473),
    (9000.0, 0.457),
    (10_000.0, 0.444),
    (12_000.0, 0.417),
    (14_000.0, 0.391),
    (16_000.0, 0.368),
];
/// 同一批人的步数中位数：60 岁以下 7,803，60 岁及以上 5,649。
const STEPS_TYPICAL: (f64, f64) = (7803.0, 5649.0);

/// 两条年龄层曲线在 55–65 岁之间线性混合：免得过 60 岁生日那天数字跳一下（自定的平滑）。
fn over_60_weight(age: f64) -> f64 {
    ((age - 55.0) / 10.0).clamp(0.0, 1.0)
}

pub fn steps_typical(age: f64) -> f64 {
    let w = over_60_weight(age);
    STEPS_TYPICAL.0 * (1.0 - w) + STEPS_TYPICAL.1 * w
}

pub fn steps_ln_hr(steps: f64, age: f64) -> f64 {
    let w = over_60_weight(age);
    ln_hr(&STEPS_UNDER_60, steps) * (1.0 - w) + ln_hr(&STEPS_OVER_60, steps) * w
}

pub fn steps_relative_se(age: f64) -> f64 {
    let w = over_60_weight(age);
    // 第三四分位对第一四分位：0.51（0.37–0.71）、0.52（0.43–0.62）。
    relative_se(0.51, 0.37, 0.71) * (1.0 - w) + relative_se(0.52, 0.43, 0.62) * w
}

/* ------------------------------ 有氧 ------------------------------ */

/// Arem 2015（PMC4451435）：661,137 人，自报休闲活动，MET-小时/周。节点取各档中点；
/// 最高档（75+）作者判断没有害处的证据，所以 31.25 之后取平。
const AEROBIC: [(f64, f64); 5] = [
    (0.0, 1.0),
    (3.75, 0.80),
    (11.25, 0.69),
    (18.75, 0.63),
    (31.25, 0.61),
];
/// 同一队列各年龄的中位数（按各档人数插值）。
const AEROBIC_TYPICAL: [(f64, f64); 3] = [(55.0, 11.4), (65.0, 13.0), (75.0, 11.3)];
/// 中等强度按 3 MET、高强度按 6 MET（ACSM 强度分档的下限）。
pub const MODERATE_MET: f64 = 3.0;
pub const VIGOROUS_MET: f64 = 6.0;

pub fn aerobic_typical(age: f64) -> f64 {
    interpolate(&AEROBIC_TYPICAL, age)
}

pub fn aerobic_ln_hr(met_hours: f64) -> f64 {
    ln_hr(&AEROBIC, met_hours)
}

/// 研究是自报、手表是全天心率区间，口径不同：在论文误差之外另加一半效应量的不确定度（**假设**）。
pub fn aerobic_relative_se() -> f64 {
    relative_se(0.61, 0.59, 0.62).hypot(0.5)
}

/// Gebel 2015（doi 10.1001/jamainternmed.2015.0541）：204,542 名 45–75 岁澳洲人，高强度占总活动的比例，
/// 已经对总活动量调整。同龄典型值取 0：Arem 的队列里 70% 的人没有高强度活动。
const VIGOROUS_SHARE: [(f64, f64); 3] = [(0.0, 1.0), (0.15, 0.91), (0.30, 0.87)];
/// 总量还没到每周 150 分钟时，占比按比例打折：几分钟里的占比没有意义。
pub const VIGOROUS_FULL_MINUTES: f64 = 150.0;

pub fn vigorous_ln_hr(share: f64) -> f64 {
    ln_hr(&VIGOROUS_SHARE, share)
}

pub fn vigorous_relative_se() -> f64 {
    relative_se(0.87, 0.81, 0.93)
}

/* ------------------------------ 力量 ------------------------------ */

/// Momma 2022（PMC9209691）：16 项队列的 J 形剂量反应，已对有氧活动调整。每周约 40 分钟最低，
/// 约 140 分钟回到 1。再往上研究少、区间很宽，这里停在 1：不拿证据不足的一段说「练多了变老」。
const STRENGTH: [(f64, f64); 7] = [
    (0.0, 1.0),
    (15.0, 0.915),
    (30.0, 0.85),
    (40.0, 0.83),
    (86.0, 0.855),
    (110.0, 0.91),
    (140.0, 1.0),
];
/// 典型的人不做力量训练：Bennie 2018（doi 10.1016/j.amepre.2018.07.022）里一半以上的美国成人一次都没有。
pub const STRENGTH_TYPICAL: f64 = 0.0;

pub fn strength_ln_hr(minutes: f64) -> f64 {
    ln_hr(&STRENGTH, minutes)
}

pub fn strength_relative_se() -> f64 {
    relative_se(0.83, 0.79, 0.86)
}

/* ------------------------------ 最大摄氧量 ------------------------------ */

/// Kodama 2009（doi 10.1001/jama.2009.681）：33 项研究，每 +1 MET（3.5 ml/kg/min）全因死亡 RR 0.87（0.84–0.90）。
pub fn vo2max_slope() -> f64 {
    0.87_f64.ln() / 3.5
}

pub fn vo2max_relative_se() -> f64 {
    relative_se(0.87, 0.84, 0.90)
}

/// 手表估算和实验室实测之间的典型误差，ml/kg/min。
pub const VO2MAX_DEVICE_ERROR: f64 = 3.5;

/// FRIEND 2015（PMC4919021）：7,783 次跑台心肺测试，无心血管病。（组内平均年龄, 第 5 / 50 / 95 百分位）。
type Percentiles = (f64, f64, f64, f64);
const FRIEND_MALE: [Percentiles; 6] = [
    (24.6, 29.0, 48.0, 66.3),
    (34.9, 27.2, 42.4, 59.8),
    (44.4, 24.2, 37.8, 55.6),
    (54.0, 20.9, 32.6, 50.7),
    (63.7, 17.4, 28.2, 43.0),
    (72.7, 16.3, 24.4, 39.7),
];
const FRIEND_FEMALE: [Percentiles; 6] = [
    (24.8, 21.7, 37.6, 56.0),
    (34.9, 19.0, 30.2, 45.8),
    (44.6, 17.0, 26.7, 41.7),
    (54.2, 16.0, 23.4, 35.9),
    (63.6, 13.4, 20.0, 29.4),
    (73.1, 13.1, 18.3, 24.1),
];

/// 同龄同性别的（第 5 百分位, 中位数, 第 95 百分位）。5–95 之外不外推。
pub fn vo2max_norm(age: f64, sex: Sex) -> (f64, f64, f64) {
    let at = |table: &[Percentiles; 6]| {
        let line = |pick: fn(&Percentiles) -> f64| {
            let nodes: Vec<(f64, f64)> = table.iter().map(|row| (row.0, pick(row))).collect();
            interpolate(&nodes, age)
        };
        (line(|r| r.1), line(|r| r.2), line(|r| r.3))
    };
    let (male, female) = (at(&FRIEND_MALE), at(&FRIEND_FEMALE));
    match sex {
        Sex::Male => male,
        Sex::Female => female,
        Sex::Unspecified => (
            (male.0 + female.0) / 2.0,
            (male.1 + female.1) / 2.0,
            (male.2 + female.2) / 2.0,
        ),
    }
}

/* ------------------------------ 静息心率 ------------------------------ */

/// Zhang 2016（PMC4754196）：46 项研究、1,246,203 人，每 +10 bpm 全因死亡 RR 1.09（1.07–1.12），近似线性。
/// 作者按发表偏倚校正后是 1.04，所以这一项可能偏大。
pub const RESTING_HR_RANGE: (f64, f64) = (45.0, 100.0);

pub fn resting_hr_slope() -> f64 {
    1.09_f64.ln() / 10.0
}

pub fn resting_hr_relative_se() -> f64 {
    relative_se(1.09, 1.07, 1.12)
}

/// Quer 2020（PMC7001906）：92,457 名 Fitbit 用户，图 3A 读点，20 岁起每 4 岁一个。
const QUER_FEMALE: [f64; 17] = [
    65.8, 66.4, 66.85, 66.87, 67.1, 67.4, 67.5, 67.6, 67.1, 66.6, 66.45, 65.6, 65.5, 64.8, 63.95,
    63.85, 63.9,
];
const QUER_MALE: [f64; 17] = [
    61.75, 61.4, 62.0, 62.7, 63.3, 64.1, 64.8, 64.7, 65.05, 64.1, 64.0, 63.0, 62.2, 61.4, 61.3,
    60.6, 59.9,
];

pub fn resting_hr_typical(age: f64, sex: Sex) -> f64 {
    let at = |table: &[f64; 17]| {
        let nodes: Vec<(f64, f64)> = table
            .iter()
            .enumerate()
            .map(|(index, value)| (20.0 + 4.0 * index as f64, *value))
            .collect();
        interpolate(&nodes, age)
    };
    match sex {
        Sex::Male => at(&QUER_MALE),
        Sex::Female => at(&QUER_FEMALE),
        Sex::Unspecified => (at(&QUER_MALE) + at(&QUER_FEMALE)) / 2.0,
    }
}

/* ------------------------------ 睡眠 ------------------------------ */

/// Windred 2024（PMC10782501）：60,977 名英国生物样本库成员，腕部加速度计一周，五分位中位时长，
/// 已对规律性和体力活动调整。第二、三档 0.88 / 0.90 的倒挂在误差之内，合并成 0.89，保持单调。
/// 最短一档以下不外推。
const SLEEP_HOURS: [(f64, f64); 5] = [
    (5.54, 1.0),
    (6.34, 0.89),
    (6.82, 0.89),
    (7.28, 0.84),
    (7.94, 0.84),
];
/// 同一队列的中位时长。
pub const SLEEP_TYPICAL_HOURS: f64 = 6.82;

pub fn sleep_ln_hr(hours: f64) -> f64 {
    ln_hr(&SLEEP_HOURS, hours)
}

pub fn sleep_relative_se() -> f64 {
    relative_se(0.84, 0.71, 0.99)
}

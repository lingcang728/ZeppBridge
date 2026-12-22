//! 年龄魔方：按公开研究，把平时的习惯换算成「对应的年龄」。
//!
//! 六面 = 睡眠、步数、有氧、力量、最大摄氧量、静息心率。每面先和**同龄人的典型值**比出 lnHR 的差 ℓ，
//! 乘上重叠系数 k 和数据覆盖率 c 相加，再按 Gompertz 斜率换成岁数：
//!
//! ```text
//! L = clip(Σ k·c·ℓ, ln 0.4, ln 2.5)      估算年龄 = 实际年龄 + L / b
//! ```
//!
//! 所以六面的岁数加起来正好等于总差（截断时按同一比例缩）。这是对人群研究的换算，不是诊断，
//! 也不是「身体的真实年龄」。没有的数据就是没有：不用 0，也不用平均值冒充。
//!
//! 数字全在 [`contract`]，按天整理在 [`series`]，取数在 `storage::body_age`。

pub mod contract;
pub mod phenoage;
pub mod series;
#[cfg(test)]
mod tests;

use chrono::{Datelike, Duration, NaiveDate};
use contract as c;
use serde::{Deserialize, Serialize};
pub use series::{DayObservation, Observations, SleepRegularity};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Factor {
    Sleep,
    Steps,
    Aerobic,
    Strength,
    Vo2max,
    RestingHr,
}

impl Factor {
    pub const ALL: [Factor; 6] = [
        Factor::Sleep,
        Factor::Steps,
        Factor::Aerobic,
        Factor::Strength,
        Factor::Vo2max,
        Factor::RestingHr,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sex {
    Male,
    Female,
    /// 不愿意填：取两边常模的平均。
    Unspecified,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyAgeSettings {
    /// `YYYY-MM`。只要到月：够算年龄，也不必存完整生日。
    pub birth_month: Option<String>,
    pub sex: Option<Sex>,
    pub window_days: u32,
    pub excluded: Vec<Factor>,
    /// 「力量训练都会记录」。没问过 = `None`，和「不是」一样按缺失算。
    pub strength_confirmed: Option<bool>,
}

impl Default for BodyAgeSettings {
    fn default() -> Self {
        Self {
            birth_month: None,
            sex: None,
            window_days: c::DEFAULT_WINDOW,
            excluded: Vec::new(),
            strength_confirmed: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BodyAgeStatus {
    Ready,
    /// 还没填出生年月和性别。
    NeedsProfile,
    /// 不在原始研究覆盖的 20–79 岁。
    AgeOutOfRange,
    /// 可计的面不到 3 个，或完整度不到 40%。
    NotEnoughData,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FactorStatus {
    Counted,
    /// 用户排除的。
    Excluded,
    /// 力量：没确认「都会记录」。
    Unconfirmed,
    /// 有一些数据，还不够算。
    TooFewDays,
    /// 最大摄氧量：最近一次读数超过 180 天。
    Stale,
    /// 这段时间里一条都没有。
    NoData,
}

/// 一面里的一项读数。有氧有两项（总量、高强度占比），其余一项。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactorPart {
    pub part: &'static str,
    pub value: f64,
    /// 同龄人的典型值；不知道年龄性别时为空。
    pub typical: Option<f64>,
    pub unit: &'static str,
    /// 这一项让估算年龄变化几岁；只有计入的面才有。
    pub years: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactorReport {
    pub factor: Factor,
    pub status: FactorStatus,
    /// 正 = 让年龄变大，负 = 变小。没计入就是空。
    pub years: Option<f64>,
    pub parts: Vec<FactorPart>,
    pub days_used: u32,
    /// 到这么多天，这一面才按满分计。最大摄氧量不按天数，给 0。
    pub days_full: u32,
    /// 还差几天才能计入（够了是 0）。
    pub days_needed: u32,
    /// 0–1：数据越少，这一面越往 0 收。
    pub coverage: f64,
    pub last_date: Option<NaiveDate>,
    /// 首项读数从低到高时对应的岁数（满覆盖）：说明「多一点、少一点会怎样」。
    pub curve: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentTrend {
    pub window_days: u32,
    pub estimated_age: f64,
    /// 近 30 天 − 主窗口。负 = 最近的习惯更年轻。
    pub difference_years: f64,
    /// 变化最大的两面，和各自差了几岁。
    pub movers: Vec<(Factor, f64)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyAgeReport {
    pub model_version: &'static str,
    pub status: BodyAgeStatus,
    /// 数据截到这一天之前（不含）。每周一往前走一格，或者手动重算那天。
    pub as_of: NaiveDate,
    pub window_days: u32,
    pub window_start: NaiveDate,
    pub window_end: NaiveDate,
    pub settings: BodyAgeSettings,
    pub actual_age: Option<f64>,
    pub estimated_age: Option<f64>,
    pub difference_years: Option<f64>,
    /// 95% 估算范围。只含研究本身的不确定度，所以偏窄。
    pub range: Option<(f64, f64)>,
    /// 六面之和超过上下限，被截断并按比例缩过。
    pub capped: bool,
    pub completeness: f64,
    pub completeness_level: &'static str,
    pub factors: Vec<FactorReport>,
    pub recent: Option<RecentTrend>,
    /// 睡眠规律性只供参考，不计入年龄：手表的睡眠识别和原研究的加速度计算法没有可比性证据。
    pub sleep_regularity: Option<SleepRegularity>,
}

/// 出生年月 → `on` 那天的年龄（岁，带小数）。生日按当月 15 日算。
pub fn age_on(birth_month: &str, on: NaiveDate) -> Option<f64> {
    let birth = NaiveDate::parse_from_str(&format!("{birth_month}-15"), "%Y-%m-%d").ok()?;
    (birth <= on && birth.year() >= 1900).then(|| (on - birth).num_days() as f64 / 365.2425)
}

/// 已经乘过 k 和 c 的一项。
#[derive(Debug, Clone, Copy)]
pub(crate) struct Term {
    pub weight: f64,
    pub ell: f64,
    pub se: f64,
}

pub(crate) struct Combined {
    /// 截断后的 L。
    pub total: f64,
    /// 截断时各项一起乘的比例；没截断是 1。
    pub scale: f64,
    pub se: f64,
}

pub(crate) fn combine(terms: &[Term]) -> Combined {
    let raw: f64 = terms.iter().map(|t| t.weight * t.ell).sum();
    let total = raw.clamp(c::L_MIN, c::L_MAX);
    Combined {
        total,
        scale: if raw == total { 1.0 } else { total / raw },
        se: terms
            .iter()
            .map(|t| (t.weight * t.se).powi(2))
            .sum::<f64>()
            .sqrt(),
    }
}

/// 一面里的一项：读数、典型值和它的 lnHR 曲线。
struct Reading {
    part: &'static str,
    unit: &'static str,
    value: Option<f64>,
    typical: f64,
    k: f64,
    /// ℓ 的相对标准误，和不随距离变的那部分（最大摄氧量的估算误差）。
    relative_se: f64,
    fixed_se: f64,
    domain: (f64, f64),
    ln_hr: Box<dyn Fn(f64) -> f64>,
}

impl Reading {
    fn ell(&self, x: f64) -> f64 {
        (self.ln_hr)(x) - (self.ln_hr)(self.typical)
    }

    fn samples(&self, count: usize) -> impl Iterator<Item = (f64, f64)> + '_ {
        let (low, high) = self.domain;
        (0..count).map(move |i| {
            let x = low + (high - low) * i as f64 / (count - 1) as f64;
            (x, self.k * self.ell(x))
        })
    }

    /// 这一项最多能让 L 动多少，当完整度的权重。
    fn weight(&self) -> f64 {
        self.samples(41).map(|(_, l)| l.abs()).fold(0.0, f64::max)
    }
}

struct FactorInput {
    factor: Factor,
    status: FactorStatus,
    readings: Vec<Reading>,
    days_used: u32,
    days_full: u32,
    days_needed: u32,
    coverage: f64,
    last_date: Option<NaiveDate>,
}

/// 覆盖率：有效天数占「窗口一半」的比例，少于 [`c::MIN_DAYS`] 不计。
fn coverage(days: u32, window: u32) -> (FactorStatus, f64, u32, u32) {
    let full = c::MIN_DAYS.max((c::FULL_COVERAGE_SHARE * f64::from(window)).ceil() as u32);
    let needed = c::MIN_DAYS.saturating_sub(days);
    let status = match (days, needed) {
        (0, _) => FactorStatus::NoData,
        (_, 0) => FactorStatus::Counted,
        _ => FactorStatus::TooFewDays,
    };
    let share = (f64::from(days) / f64::from(full)).min(1.0);
    (status, share, full, needed)
}

fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

pub(crate) fn median(values: &[f64]) -> Option<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.len() / 2;
    match sorted.len() {
        0 => None,
        n if n % 2 == 1 => Some(sorted[mid]),
        _ => Some((sorted[mid - 1] + sorted[mid]) / 2.0),
    }
}

/// 六面在 `[start, end)` 里的读数。
fn read_factors(
    observations: &Observations,
    settings: &BodyAgeSettings,
    age: f64,
    sex: Sex,
    start: NaiveDate,
    end: NaiveDate,
) -> Vec<FactorInput> {
    let window = (end - start).num_days() as u32;
    // 有效日只看戴没戴，不看步数多少：卧床一周也是真实的一周。
    let valid: Vec<(NaiveDate, &DayObservation)> = observations
        .days
        .range(start..end)
        .filter(|(_, day)| day.worn_slots >= c::VALID_DAY_SLOTS)
        .map(|(date, day)| (*date, day))
        .collect();
    let collect = |pick: &dyn Fn(&DayObservation) -> Option<f64>| {
        let mut values = Vec::new();
        let mut last = None;
        for (date, day) in &valid {
            if let Some(value) = pick(day) {
                values.push(value);
                last = Some(*date);
            }
        }
        (values, last)
    };
    let by_days = |factor, days: usize, last_date, readings| {
        let (status, coverage, days_full, days_needed) = coverage(days as u32, window);
        FactorInput {
            factor,
            status,
            readings,
            days_used: days as u32,
            days_full,
            days_needed,
            coverage,
            last_date,
        }
    };

    let nights: Vec<(NaiveDate, f64)> = observations
        .days
        .range(start..end)
        .filter_map(|(date, day)| day.sleep_minutes.map(|m| (*date, m / 60.0)))
        .collect();
    let sleep_hours: Vec<f64> = nights.iter().map(|night| night.1).collect();
    let sleep = by_days(
        Factor::Sleep,
        nights.len(),
        nights.last().map(|night| night.0),
        vec![Reading {
            part: "sleep_duration",
            unit: "h",
            value: median(&sleep_hours),
            typical: c::SLEEP_TYPICAL_HOURS,
            k: c::K_SLEEP,
            relative_se: c::sleep_relative_se(),
            fixed_se: 0.0,
            domain: (4.5, 9.0),
            ln_hr: Box::new(c::sleep_ln_hr),
        }],
    );

    let (steps, steps_last) = collect(&|day| day.steps);
    let steps = by_days(
        Factor::Steps,
        steps.len(),
        steps_last,
        vec![Reading {
            part: "daily_steps",
            unit: "steps",
            value: mean(&steps),
            typical: c::steps_typical(age),
            k: c::K_STEPS,
            relative_se: c::steps_relative_se(age),
            fixed_se: 0.0,
            domain: (1500.0, 15_000.0),
            ln_hr: Box::new(move |x| c::steps_ln_hr(x, age)),
        }],
    );

    // 两档都有的日子才算；0 分钟是真的一分钟都没进区间。
    let (vigorous, zones_last) = collect(&|day| day.moderate_minutes.and(day.vigorous_minutes));
    let (moderate, _) = collect(&|day| day.vigorous_minutes.and(day.moderate_minutes));
    let weekly = mean(&moderate)
        .zip(mean(&vigorous))
        .map(|(m, v)| (m * 7.0, v * 7.0));
    let aerobic = by_days(
        Factor::Aerobic,
        vigorous.len(),
        zones_last,
        vec![
            Reading {
                part: "aerobic_volume",
                unit: "MET-h/week",
                value: weekly.map(|(m, v)| (m * c::MODERATE_MET + v * c::VIGOROUS_MET) / 60.0),
                typical: c::aerobic_typical(age),
                k: c::K_AEROBIC,
                relative_se: c::aerobic_relative_se(),
                fixed_se: 0.0,
                domain: (0.0, 40.0),
                ln_hr: Box::new(c::aerobic_ln_hr),
            },
            Reading {
                part: "vigorous_share",
                unit: "%",
                value: weekly.map(|(m, v)| {
                    let minutes = m + v;
                    if minutes <= 0.0 {
                        return 0.0;
                    }
                    100.0 * v / minutes * (minutes / c::VIGOROUS_FULL_MINUTES).min(1.0)
                }),
                typical: 0.0,
                k: c::K_VIGOROUS,
                relative_se: c::vigorous_relative_se(),
                fixed_se: 0.0,
                domain: (0.0, 50.0),
                ln_hr: Box::new(|percent| c::vigorous_ln_hr(percent / 100.0)),
            },
        ],
    );

    // 确认「都会记录」之后，戴着表又没有力量运动的日子就是真的没练；没确认时不猜。
    let sessions: Vec<(NaiveDate, f64)> = observations
        .strength
        .iter()
        .filter(|(date, _)| (start..end).contains(date))
        .copied()
        .collect();
    let mut known: std::collections::BTreeSet<NaiveDate> =
        valid.iter().map(|(date, _)| *date).collect();
    known.extend(sessions.iter().map(|(date, _)| *date));
    let minutes: f64 = sessions.iter().map(|(_, minutes)| minutes).sum();
    let mut strength = by_days(
        Factor::Strength,
        known.len(),
        sessions.last().map(|(date, _)| *date),
        vec![Reading {
            part: "strength_minutes",
            unit: "min/week",
            value: (!known.is_empty()).then(|| minutes / known.len() as f64 * 7.0),
            typical: c::STRENGTH_TYPICAL,
            k: c::K_STRENGTH,
            relative_se: c::strength_relative_se(),
            fixed_se: 0.0,
            domain: (0.0, 180.0),
            ln_hr: Box::new(c::strength_ln_hr),
        }],
    );
    if settings.strength_confirmed != Some(true) {
        strength.status = FactorStatus::Unconfirmed;
    }

    // 读数很稀，不按天数、按新旧算；往回看 180 天，和窗口长短无关。
    let latest = observations
        .vo2max
        .iter()
        .rfind(|(date, _)| *date < end)
        .copied();
    let vo2max_age = latest.map(|(date, _)| (end - date).num_days());
    let (low, typical, high) = c::vo2max_norm(age, sex);
    let slope = c::vo2max_slope();
    let vo2max = FactorInput {
        factor: Factor::Vo2max,
        status: match vo2max_age {
            None => FactorStatus::NoData,
            Some(days) if days >= c::VO2MAX_STALE_DAYS => FactorStatus::Stale,
            Some(_) => FactorStatus::Counted,
        },
        readings: vec![Reading {
            part: "vo2max",
            unit: "ml/kg/min",
            value: latest.map(|(_, value)| value),
            typical,
            k: c::K_VO2MAX,
            relative_se: c::vo2max_relative_se(),
            fixed_se: slope.abs() * c::VO2MAX_DEVICE_ERROR,
            domain: (low, high),
            ln_hr: Box::new(move |x: f64| slope * x.clamp(low, high)),
        }],
        days_used: observations
            .vo2max
            .iter()
            .filter(|(date, _)| (start..end).contains(date))
            .count() as u32,
        days_full: 0,
        days_needed: 0,
        coverage: vo2max_age.map_or(0.0, |days| {
            ((c::VO2MAX_STALE_DAYS - days) as f64
                / (c::VO2MAX_STALE_DAYS - c::VO2MAX_FRESH_DAYS) as f64)
                .clamp(0.0, 1.0)
        }),
        last_date: latest.map(|(date, _)| date),
    };

    let (hr, hr_last) = collect(&|day| day.resting_hr);
    let resting_hr = by_days(
        Factor::RestingHr,
        hr.len(),
        hr_last,
        vec![Reading {
            part: "resting_hr",
            unit: "bpm",
            value: median(&hr),
            typical: c::resting_hr_typical(age, sex),
            k: c::K_RESTING_HR,
            relative_se: c::resting_hr_relative_se(),
            fixed_se: 0.0,
            domain: c::RESTING_HR_RANGE,
            ln_hr: Box::new(|x: f64| {
                c::resting_hr_slope() * x.clamp(c::RESTING_HR_RANGE.0, c::RESTING_HR_RANGE.1)
            }),
        }],
    );

    let mut all = vec![sleep, steps, aerobic, strength, vo2max, resting_hr];
    for input in &mut all {
        if settings.excluded.contains(&input.factor) {
            input.status = FactorStatus::Excluded;
        }
        if input.status != FactorStatus::Counted {
            input.coverage = 0.0;
        }
    }
    all
}

struct Estimate {
    ready: bool,
    delta: f64,
    margin: f64,
    capped: bool,
    completeness: f64,
    factors: Vec<FactorReport>,
}

fn estimate(inputs: Vec<FactorInput>) -> Estimate {
    let mut terms = Vec::new();
    let (mut have, mut possible) = (0.0, 0.0);
    for input in &inputs {
        for reading in &input.readings {
            let weight = reading.weight();
            possible += weight;
            have += weight * input.coverage;
            if input.status != FactorStatus::Counted {
                continue;
            }
            if let Some(value) = reading.value {
                let ell = reading.ell(value);
                terms.push(Term {
                    weight: reading.k * input.coverage,
                    ell,
                    se: (ell * reading.relative_se).hypot(reading.fixed_se),
                });
            }
        }
    }
    let combined = combine(&terms);
    let completeness = if possible > 0.0 { have / possible } else { 0.0 };
    let counted = inputs
        .iter()
        .filter(|input| input.status == FactorStatus::Counted)
        .count();
    let ready = counted >= c::MIN_FACTORS && completeness >= c::MIN_COMPLETENESS;
    let factors = inputs
        .into_iter()
        .map(|input| {
            // 不出总数的时候也不给单面的岁数：那会被当成结论。
            let counts = ready && input.status == FactorStatus::Counted;
            let parts: Vec<FactorPart> = input
                .readings
                .iter()
                .filter_map(|reading| {
                    let value = reading.value?;
                    Some(FactorPart {
                        part: reading.part,
                        value,
                        typical: Some(reading.typical),
                        unit: reading.unit,
                        years: counts.then(|| {
                            reading.k * input.coverage * reading.ell(value) * combined.scale
                                / c::GOMPERTZ_B
                        }),
                    })
                })
                .collect();
            FactorReport {
                factor: input.factor,
                status: input.status,
                years: counts.then(|| parts.iter().filter_map(|part| part.years).sum()),
                curve: input.readings[0]
                    .samples(28)
                    .map(|(x, l)| (x, l / c::GOMPERTZ_B))
                    .collect(),
                parts,
                days_used: input.days_used,
                days_full: input.days_full,
                days_needed: input.days_needed,
                coverage: input.coverage,
                last_date: input.last_date,
            }
        })
        .collect();
    Estimate {
        ready,
        delta: combined.total / c::GOMPERTZ_B,
        margin: 1.96 * combined.se / c::GOMPERTZ_B,
        capped: combined.scale != 1.0,
        completeness,
        factors,
    }
}

/// `as_of` 之前（不含）窗口里的数据，按设置算一次。
pub fn evaluate(
    observations: &Observations,
    settings: &BodyAgeSettings,
    as_of: NaiveDate,
) -> BodyAgeReport {
    let window = settings.window_days;
    let start = as_of - Duration::days(i64::from(window));
    let actual_age = settings
        .birth_month
        .as_deref()
        .and_then(|birth| age_on(birth, as_of));
    let profile = actual_age.zip(settings.sex);
    let in_range = |age: f64| (c::AGE_RANGE.0..c::AGE_RANGE.1).contains(&age);
    // 没填资料时也照样整理数据：界面能先说清楚「已经有多少天、还缺什么」。
    let (age, sex) = profile.unwrap_or((40.0, Sex::Unspecified));
    let run = |from| estimate(read_factors(observations, settings, age, sex, from, as_of));
    let main = run(start);
    let status = match profile {
        None => BodyAgeStatus::NeedsProfile,
        Some((age, _)) if !in_range(age) => BodyAgeStatus::AgeOutOfRange,
        Some(_) if !main.ready => BodyAgeStatus::NotEnoughData,
        Some(_) => BodyAgeStatus::Ready,
    };
    let ready = status == BodyAgeStatus::Ready;
    let recent = (ready && window > c::WINDOWS[0])
        .then(|| run(as_of - Duration::days(i64::from(c::WINDOWS[0]))))
        .filter(|recent| recent.ready)
        .map(|recent| {
            let mut movers: Vec<(Factor, f64)> = recent
                .factors
                .iter()
                .zip(&main.factors)
                .filter_map(|(now, usual)| Some((now.factor, now.years? - usual.years?)))
                .filter(|(_, change)| change.abs() >= 0.05)
                .collect();
            movers.sort_by(|a, b| b.1.abs().total_cmp(&a.1.abs()));
            movers.truncate(2);
            RecentTrend {
                window_days: c::WINDOWS[0],
                estimated_age: age + recent.delta,
                difference_years: recent.delta - main.delta,
                movers,
            }
        });
    let mut factors = main.factors;
    if !ready {
        for factor in &mut factors {
            factor.years = None;
            // 没有年龄性别（或不在常模范围里），典型值和曲线就不是这个人的。
            let own_norms = status == BodyAgeStatus::NotEnoughData;
            for part in &mut factor.parts {
                part.years = None;
                part.typical = part.typical.filter(|_| own_norms);
            }
            if !own_norms {
                factor.curve.clear();
            }
        }
    }
    BodyAgeReport {
        model_version: c::MODEL_VERSION,
        status,
        as_of,
        window_days: window,
        window_start: start,
        window_end: as_of - Duration::days(1),
        settings: settings.clone(),
        actual_age,
        estimated_age: ready.then_some(age + main.delta),
        difference_years: ready.then_some(main.delta),
        range: ready.then_some((
            age + main.delta - main.margin,
            age + main.delta + main.margin,
        )),
        capped: ready && main.capped,
        completeness: main.completeness,
        completeness_level: match main.completeness {
            share if share >= c::HIGH_COMPLETENESS => "high",
            share if share >= c::MEDIUM_COMPLETENESS => "medium",
            _ => "low",
        },
        factors,
        recent,
        sleep_regularity: observations.regularity.clone(),
    }
}

/// 数字每周一更新一次；用户点了重算，就从那天起按那天算，到下个周一为止。
pub fn as_of(today: NaiveDate, recalculated_on: Option<NaiveDate>) -> NaiveDate {
    let monday = today - Duration::days(i64::from(today.weekday().num_days_from_monday()));
    recalculated_on
        .filter(|day| (monday..=today).contains(day))
        .unwrap_or(monday)
}

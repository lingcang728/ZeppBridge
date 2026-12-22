//! 把库里的原始读数按这台电脑的日历整理成「每天一格」，和睡眠规律性指数。
//!
//! 时间一律先在 UTC 上算，只有「归到哪一天」才看时区：夏令时那天、跨时区飞行那天都不会多出或少掉一小时。

use chrono::{DateTime, Duration, NaiveDate, TimeZone, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

/// 半小时一格：手表按 1–30 分钟采一次心率，这个格子对各种设置都够宽。
pub const SLOT_SECONDS: i64 = 1800;
/// 主睡眠至少这么长（和睡前日志同一个门槛）。
pub const MAIN_SLEEP_MIN_MINUTES: f64 = 180.0;
const DAY_MINUTES: usize = 1440;
/// 规律性：有效配对不到 7 天不算。
const MIN_REGULARITY_DAYS: f64 = 7.0;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DayObservation {
    /// 这一天有心率样本的半小时格数。
    pub worn_slots: usize,
    pub steps: Option<f64>,
    pub moderate_minutes: Option<f64>,
    pub vigorous_minutes: Option<f64>,
    pub resting_hr: Option<f64>,
    /// 这一天醒来的主睡眠睡着了多少分钟；没有主睡眠，或那段时间没戴表，就是空。
    pub sleep_minutes: Option<f64>,
}

#[derive(Debug, Clone, Default)]
pub struct Observations {
    pub days: BTreeMap<NaiveDate, DayObservation>,
    /// 旧 → 新。
    pub vo2max: Vec<(NaiveDate, f64)>,
    /// 每场力量训练的分钟数，旧 → 新。
    pub strength: Vec<(NaiveDate, f64)>,
    pub regularity: Option<SleepRegularity>,
}

/// 一段睡眠；`awake` 是中间醒着的几段。
#[derive(Debug, Clone)]
pub struct SleepSpan {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub asleep_minutes: f64,
    pub awake: Vec<(DateTime<Utc>, DateTime<Utc>)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SleepRegularity {
    /// 睡眠规律性指数：相隔 24 小时处在同一状态（睡 / 醒）的比例，−100–100。
    pub sri: f64,
    /// 有效配对折合多少天。
    pub paired_days: f64,
}

/// 有心率样本的半小时格（UTC 纪元秒 / 1800）。
pub type WornSlots = BTreeSet<i64>;

pub fn slot_of(at: DateTime<Utc>) -> i64 {
    at.timestamp().div_euclid(SLOT_SECONDS)
}

fn local_day<Tz: TimeZone>(at: DateTime<Utc>, tz: &Tz) -> NaiveDate {
    at.with_timezone(tz).date_naive()
}

/// 每天戴了多少格。
pub fn add_worn_slots<Tz: TimeZone>(
    days: &mut BTreeMap<NaiveDate, DayObservation>,
    worn: &WornSlots,
    tz: &Tz,
) {
    for slot in worn {
        if let Some(at) = DateTime::from_timestamp(slot * SLOT_SECONDS, 0) {
            days.entry(local_day(at, tz)).or_default().worn_slots += 1;
        }
    }
}

/// 主睡眠归到醒来那天；同一天有几段，取睡着最久的。
pub fn add_main_sleep<Tz: TimeZone>(
    days: &mut BTreeMap<NaiveDate, DayObservation>,
    sleeps: &[SleepSpan],
    worn: &WornSlots,
    tz: &Tz,
) {
    for sleep in sleeps.iter().filter(|sleep| sleep.start < sleep.end) {
        let worn_during = worn
            .range(slot_of(sleep.start)..=slot_of(sleep.end))
            .next()
            .is_some();
        if sleep.asleep_minutes < MAIN_SLEEP_MIN_MINUTES || !worn_during {
            continue;
        }
        let day = days.entry(local_day(sleep.end, tz)).or_default();
        day.sleep_minutes = Some(day.sleep_minutes.unwrap_or(0.0).max(sleep.asleep_minutes));
    }
}

#[derive(Clone, Copy, PartialEq)]
enum State {
    Unknown,
    Awake,
    Asleep,
}

/// 睡眠规律性指数（SRI = 200·P − 100）。逐分钟标成 睡 / 醒 / 未知，没有心率样本的半小时就是未知；
/// 只数「现在和 24 小时后都已知」的配对，没戴表不会被当成醒着。
pub fn sleep_regularity(
    sleeps: &[SleepSpan],
    worn: &WornSlots,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
) -> Option<SleepRegularity> {
    let minutes = usize::try_from((end - start).num_minutes()).ok()?;
    if minutes <= DAY_MINUTES {
        return None;
    }
    let mut states = vec![State::Awake; minutes];
    let index = |at: DateTime<Utc>| (at - start).num_minutes().clamp(0, minutes as i64) as usize;
    let mut fill = |from: DateTime<Utc>, to: DateTime<Utc>, state| {
        if from < to {
            states[index(from)..index(to)].fill(state);
        }
    };
    for sleep in sleeps {
        fill(sleep.start, sleep.end, State::Asleep);
        for (from, to) in &sleep.awake {
            fill(*from, *to, State::Awake);
        }
    }
    for (minute, state) in states.iter_mut().enumerate() {
        if !worn.contains(&slot_of(start + Duration::minutes(minute as i64))) {
            *state = State::Unknown;
        }
    }
    let (mut paired, mut same) = (0u32, 0u32);
    for (now, later) in states.iter().zip(&states[DAY_MINUTES..]) {
        if *now != State::Unknown && *later != State::Unknown {
            paired += 1;
            same += u32::from(now == later);
        }
    }
    let paired_days = f64::from(paired) / DAY_MINUTES as f64;
    (paired_days >= MIN_REGULARITY_DAYS).then(|| SleepRegularity {
        sri: 200.0 * f64::from(same) / f64::from(paired) - 100.0,
        paired_days,
    })
}

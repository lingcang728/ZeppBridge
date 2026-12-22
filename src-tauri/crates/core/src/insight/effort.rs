//! 运动负荷 % 和今晚需睡多久。
//!
//! **负荷 %**：每次运动算 Banister TRIMP（时长 × 心率储备比例 × 指数权重，用平均心率），一天相加，
//! 再取对数、除以你自己近 90 天运动日的第 95 百分位，封顶 100。取对数是因为强度越高、每多一点越难得；
//! 只和自己比，所以 100% 是「你近来最重的那几天」，不是人的极限。
//! 指数权重用原文男性的 0.64 / 1.92；女性是 0.86 / 1.67，对「和自己比」的结果影响很小。
//!
//! **需睡多久** = 平时睡多久（近 28 晚中位数，收在成人建议的 7–9 小时里，Hirshkowitz 等 2015）
//! ＋ 近 7 晚欠下的（分几晚还，一晚最多加 1 小时）＋ 今天练得重（最多加半小时）。
//! 后两项加多少没有公认公式，是经验取法，界面照实写成「粗算」。

use super::anomaly::{median, quantile};
use crate::models::error::Result;
use crate::storage::Database;
use chrono::{Duration, NaiveDate};
use serde::Serialize;

const REFERENCE_DAYS: i64 = 90;
/// 近 90 天里至少练过这么多天，第 95 百分位才有意义。
pub const NEEDED_TRAINING_DAYS: usize = 10;
const SHOWN_DAYS: i64 = 14;

const NIGHTS_WINDOW: i64 = 28;
pub const NEEDED_NIGHTS: usize = 7;
const BASELINE_RANGE: (f64, f64) = (420.0, 540.0);
const DEBT_NIGHTS: i64 = 7;
/// 欠下的觉分几晚还。
const REPAY_NIGHTS: f64 = 4.0;
const MAX_DEBT_MINUTES: f64 = 60.0;
const MAX_LOAD_MINUTES: f64 = 30.0;
/// 负荷到这个百分比以上才加觉。
const HEAVY_FROM: f64 = 60.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EffortDay {
    pub date: String,
    pub trimp: f64,
    /// 0–100；参照还不够时是 `None`。
    pub percent: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EffortReport {
    /// 最近 14 天，一天一条，没练的那天是 0。
    pub days: Vec<EffortDay>,
    pub training_days: usize,
    pub needed_days: usize,
    /// 缺最大心率或静息心率，算不了。
    pub no_heart_rate_basis: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SleepNeed {
    pub nights: usize,
    pub needed_nights: usize,
    /// 晚数不够时，下面几项都是 `None`。
    pub baseline_minutes: Option<f64>,
    pub debt_minutes: Option<f64>,
    pub load_minutes: Option<f64>,
    pub total_minutes: Option<f64>,
}

fn trimp(minutes: f64, average: f64, resting: f64, maximum: f64) -> f64 {
    let reserve = ((average - resting) / (maximum - resting)).clamp(0.0, 1.0);
    minutes * reserve * 0.64 * (1.92 * reserve).exp()
}

fn percent(value: f64, reference: f64) -> f64 {
    (100.0 * value.ln_1p() / reference.ln_1p()).clamp(0.0, 100.0)
}

fn sleep_need(nights: &[(NaiveDate, f64)], load: Option<f64>, today: NaiveDate) -> SleepNeed {
    let mut need = SleepNeed {
        nights: nights.len(),
        needed_nights: NEEDED_NIGHTS,
        baseline_minutes: None,
        debt_minutes: None,
        load_minutes: None,
        total_minutes: None,
    };
    if nights.len() < NEEDED_NIGHTS {
        return need;
    }
    let mut minutes: Vec<f64> = nights.iter().map(|(_, value)| *value).collect();
    minutes.sort_by(f64::total_cmp);
    let baseline = median(&minutes).clamp(BASELINE_RANGE.0, BASELINE_RANGE.1);
    /* 多睡的那几晚抵得掉前面欠的；没记到的晚上不算欠。 */
    let owed: f64 = nights
        .iter()
        .filter(|(date, _)| *date > today - Duration::days(DEBT_NIGHTS))
        .map(|(_, value)| baseline - value)
        .sum();
    let debt = (owed.max(0.0) / REPAY_NIGHTS).min(MAX_DEBT_MINUTES).round();
    let heavy = ((load.unwrap_or(0.0) - HEAVY_FROM) / (100.0 - HEAVY_FROM)).clamp(0.0, 1.0);
    let extra = (heavy * MAX_LOAD_MINUTES).round();
    need.baseline_minutes = Some(baseline);
    need.debt_minutes = Some(debt);
    need.load_minutes = Some(extra);
    need.total_minutes = Some(baseline + debt + extra);
    need
}

impl Database {
    pub fn effort_report(&self, today: NaiveDate) -> Result<EffortReport> {
        let bases = self.heart_rate_bases()?;
        let preference = self.heart_rate_zone_preference()?;
        let pick = |kind: &str, chosen: Option<&str>| {
            let mut of_kind = bases.iter().filter(|basis| basis.kind == kind);
            of_kind
                .clone()
                .find(|basis| Some(basis.id.as_str()) == chosen)
                .or_else(|| of_kind.next())
                .map(|basis| basis.value)
        };
        let mut report = EffortReport {
            days: Vec::new(),
            training_days: 0,
            needed_days: NEEDED_TRAINING_DAYS,
            no_heart_rate_basis: true,
        };
        let (Some(maximum), Some(resting)) = (
            pick("max_hr", preference.max_basis.as_deref()),
            pick("resting_hr", preference.resting_basis.as_deref()),
        ) else {
            return Ok(report);
        };
        if maximum <= resting {
            return Ok(report);
        }
        report.no_heart_rate_basis = false;

        let mut by_day = std::collections::BTreeMap::<NaiveDate, f64>::new();
        for (date, minutes, average) in
            self.workout_heart_rate_averages(today - Duration::days(REFERENCE_DAYS - 1), today)?
        {
            *by_day.entry(date).or_default() += trimp(minutes, average, resting, maximum);
        }
        let mut trained: Vec<f64> = by_day
            .values()
            .copied()
            .filter(|value| *value > 0.0)
            .collect();
        trained.sort_by(f64::total_cmp);
        report.training_days = trained.len();
        let reference = (trained.len() >= NEEDED_TRAINING_DAYS).then(|| quantile(&trained, 0.95));
        report.days = (0..SHOWN_DAYS)
            .rev()
            .map(|back| {
                let date = today - Duration::days(back);
                let trimp = by_day.get(&date).copied().unwrap_or(0.0);
                EffortDay {
                    date: date.to_string(),
                    trimp: trimp.round(),
                    percent: reference.map(|reference| percent(trimp, reference).round()),
                }
            })
            .collect();
        Ok(report)
    }

    pub fn sleep_need(&self, today: NaiveDate) -> Result<SleepNeed> {
        let nights: Vec<(NaiveDate, f64)> = self
            .main_sleeps(today - Duration::days(NIGHTS_WINDOW - 1), today)?
            .into_iter()
            .map(|night| (night.date, night.minutes))
            .collect();
        let load = self
            .effort_report(today)?
            .days
            .last()
            .and_then(|day| day.percent);
        Ok(sleep_need(&nights, load, today))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn nights(minutes: &[f64]) -> Vec<(NaiveDate, f64)> {
        minutes
            .iter()
            .rev()
            .enumerate()
            .map(|(back, value)| (day("2026-02-28") - Duration::days(back as i64), *value))
            .collect()
    }

    #[test]
    fn harder_minutes_weigh_more_and_the_scale_is_your_own() {
        let easy = trimp(60.0, 120.0, 50.0, 190.0);
        let hard = trimp(60.0, 160.0, 50.0, 190.0);
        assert!(hard > easy * 2.0);
        assert_eq!(trimp(60.0, 45.0, 50.0, 190.0), 0.0);
        assert_eq!(percent(0.0, 100.0), 0.0);
        assert_eq!(percent(100.0, 100.0), 100.0);
        assert_eq!(percent(500.0, 100.0), 100.0);
        /* 对数：只有一半的量也远不止 50%。 */
        assert!(percent(50.0, 100.0) > 80.0);
    }

    #[test]
    fn a_short_week_and_a_hard_day_ask_for_more_sleep() {
        let usual = sleep_need(&nights(&[480.0; 14]), Some(0.0), day("2026-02-28"));
        assert_eq!(usual.total_minutes, Some(480.0));

        let mut short = [480.0; 21];
        short[18..].fill(400.0);
        let need = sleep_need(&nights(&short), Some(80.0), day("2026-02-28"));
        assert_eq!(need.baseline_minutes, Some(480.0));
        assert_eq!(need.debt_minutes, Some(60.0));
        assert_eq!(need.load_minutes, Some(15.0));
        assert_eq!(need.total_minutes, Some(555.0));
    }

    #[test]
    fn a_chronically_short_sleeper_is_not_told_six_hours_is_enough() {
        let need = sleep_need(&nights(&[360.0; 14]), None, day("2026-02-28"));
        assert_eq!(need.baseline_minutes, Some(420.0));
        assert_eq!(need.debt_minutes, Some(60.0));
    }

    #[test]
    fn too_few_nights_gives_no_number() {
        let need = sleep_need(&nights(&[480.0; 6]), None, day("2026-02-28"));
        assert_eq!(need.total_minutes, None);
        assert_eq!(need.nights, 6);
    }

    #[test]
    fn effort_needs_a_heart_rate_basis_and_enough_training_days() {
        let db = Database::in_memory().unwrap();
        let today = day("2026-02-28");
        assert!(db.effort_report(today).unwrap().no_heart_rate_basis);
        db.conn
            .execute(
                "INSERT INTO daily_metrics(date, metric, value, unit, source_scope)
                 VALUES('2026-02-01', 'device_resting_hr', 50, 'bpm', 'device')",
                [],
            )
            .unwrap();
        let add = |back: i64| {
            let date = today - Duration::days(back);
            db.conn
                .execute(
                    "INSERT INTO workouts(workout_id, workout_type, start_time, end_time, avg_hr, max_hr, source_scope)
                     VALUES(?1, 'run', ?2, ?3, 150, 190, 'device')",
                    [format!("w{back}"), format!("{date}T06:00:00+00:00"), format!("{date}T06:40:00+00:00")],
                )
                .unwrap();
        };
        (0..9).for_each(|index| add(index * 3));
        let report = db.effort_report(today).unwrap();
        assert_eq!((report.training_days, report.days.len()), (9, 14));
        assert_eq!(report.days.last().unwrap().percent, None);
        add(40);
        let report = db.effort_report(today).unwrap();
        assert_eq!(report.days.last().unwrap().percent, Some(100.0));
        assert_eq!(report.days[12].percent, Some(0.0));
    }
}

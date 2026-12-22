//! 「看关联」：记过的事和**当晚睡眠、第二天早上**的身体信号放在一起看有没有差别。
//!
//! - 有它的日子减去没有它的日子，两边各至少 5 天才给结论，不够就只报数了几天；
//! - 「没有」只认那天确实记过、但没记这件事的日子；什么都没记的日子不知道有没有，不拿来比；
//! - 差值的范围用自助法（重抽 2000 次取中间 95%）。范围跨过 0 就是看不出差别；
//! - 只说一起出现，不说谁造成谁：界面不写「因为」。

use super::anomaly::quantile;
use crate::models::error::Result;
use crate::storage::Database;
use chrono::{Duration, NaiveDate, Timelike};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub const MIN_EACH_SIDE: usize = 5;
const WINDOW_DAYS: i64 = 180;
const RESAMPLES: usize = 2000;
/// 这个钟点以后喝的咖啡因算「下午的」。
const LATE_CAFFEINE_HOUR: u32 = 14;
/// 看哪几样结果，和界面同一个顺序。
const OUTCOMES: [&str; 4] = ["sleep_score", "sleep_hrv", "sleep_rhr", "readiness"];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LinkOutcome {
    pub metric: &'static str,
    /// 有它的日子平均高出多少（负数是低）。
    pub delta: f64,
    pub low: f64,
    pub high: f64,
    /// 范围没跨过 0：看得出差别。
    pub clear: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DayLink {
    /// `late_caffeine`、`strength`，或睡前标签 `bedtime_<码>`。
    pub tag: String,
    pub days_with: usize,
    pub days_without: usize,
    /// 两边天数都够的那几样结果；空着就是还不够。
    pub outcomes: Vec<LinkOutcome>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DayLinks {
    pub min_days: usize,
    pub links: Vec<DayLink>,
}

/// 固定种子的 xorshift：同一份数据每次打开都是同一个范围。
struct Lottery(u64);
impl Lottery {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
}

fn mean(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

/// 两组的平均差和 95% 范围。
fn difference(with: &[f64], without: &[f64]) -> (f64, f64, f64) {
    let mut lottery = Lottery(0x5eed_1234_abcd_0001);
    let mut resample = |values: &[f64]| {
        let sum: f64 = (0..values.len())
            .map(|_| values[lottery.below(values.len())])
            .sum();
        sum / values.len() as f64
    };
    let mut deltas: Vec<f64> = (0..RESAMPLES)
        .map(|_| resample(with) - resample(without))
        .collect();
    deltas.sort_by(f64::total_cmp);
    (
        mean(with) - mean(without),
        quantile(&deltas, 0.025),
        quantile(&deltas, 0.975),
    )
}

/// `with` / `without` 都是**醒来那天**。
fn link(
    tag: String,
    with: &BTreeSet<NaiveDate>,
    without: &BTreeSet<NaiveDate>,
    outcomes: &[(&'static str, HashMap<NaiveDate, f64>)],
) -> DayLink {
    DayLink {
        tag,
        days_with: with.len(),
        days_without: without.len(),
        outcomes: outcomes
            .iter()
            .filter_map(|(metric, values)| {
                let pick = |days: &BTreeSet<NaiveDate>| -> Vec<f64> {
                    days.iter()
                        .filter_map(|day| values.get(day).copied())
                        .collect()
                };
                let (with, without) = (pick(with), pick(without));
                if with.len() < MIN_EACH_SIDE || without.len() < MIN_EACH_SIDE {
                    return None;
                }
                let (delta, low, high) = difference(&with, &without);
                Some(LinkOutcome {
                    metric,
                    delta,
                    low,
                    high,
                    clear: low > 0.0 || high < 0.0,
                })
            })
            .collect(),
    }
}

impl Database {
    pub fn day_links(&self, today: NaiveDate) -> Result<DayLinks> {
        let from = today - Duration::days(WINDOW_DAYS);
        let next = |day: NaiveDate| day + Duration::days(1);
        let nights = self.main_sleeps(from, today)?;
        let mut outcomes = Vec::new();
        for metric in OUTCOMES {
            let values: HashMap<NaiveDate, f64> = if metric == "sleep_score" {
                nights
                    .iter()
                    .filter_map(|night| Some((night.date, night.score?)))
                    .collect()
            } else {
                self.daily_values(metric, from, today)?
                    .into_iter()
                    .filter(|(_, value)| *value > 0.0)
                    .collect()
            };
            outcomes.push((metric, values));
        }
        let mut links = Vec::new();

        // 下午的咖啡因：和「那天记过喝的，但下午没有咖啡因」比。
        let log = self.daily_log(&from.to_string(), &today.to_string(), today)?;
        let mut drank: BTreeMap<NaiveDate, bool> = BTreeMap::new();
        for drink in &log.drinks {
            let Ok(day) = drink.date.parse::<NaiveDate>() else {
                continue;
            };
            let late = drink.input.caffeine_mg > 0.0
                && chrono::DateTime::parse_from_rfc3339(&drink.input.drunk_at)
                    .is_ok_and(|at| at.with_timezone(&chrono::Local).hour() >= LATE_CAFFEINE_HOUR);
            *drank.entry(next(day)).or_default() |= late;
        }
        let split = |days: &BTreeMap<NaiveDate, bool>, want: bool| -> BTreeSet<NaiveDate> {
            days.iter()
                .filter(|(_, tagged)| **tagged == want)
                .map(|(day, _)| *day)
                .collect()
        };
        links.push(link(
            "late_caffeine".into(),
            &split(&drank, true),
            &split(&drank, false),
            &outcomes,
        ));

        // 力量训练是手表或手动记下的，不靠想起来打标签：戴着表睡的每一天都能比。
        let lifted: BTreeSet<NaiveDate> = self
            .strength_minutes(from, today)?
            .iter()
            .filter_map(|each| each.date.parse::<NaiveDate>().ok())
            .map(next)
            .collect();
        let slept: BTreeMap<NaiveDate, bool> = nights
            .iter()
            .map(|night| (night.date, lifted.contains(&night.date)))
            .collect();
        links.push(link(
            "strength".into(),
            &split(&slept, true),
            &split(&slept, false),
            &outcomes,
        ));

        // 睡前标签本来就记在醒来那天。
        let journal: Vec<_> = self
            .sleep_journal_range(&from.to_string(), &today.to_string())?
            .into_iter()
            .filter(|entry| !entry.is_empty())
            .filter_map(|entry| Some((entry.date.parse::<NaiveDate>().ok()?, entry.behaviors)))
            .collect();
        let tags: BTreeSet<u8> = journal
            .iter()
            .flat_map(|(_, behaviors)| behaviors.iter().filter_map(|code| code.parse().ok()))
            .collect();
        for tag in tags {
            let code = tag.to_string();
            let days: BTreeMap<NaiveDate, bool> = journal
                .iter()
                .map(|(day, behaviors)| (*day, behaviors.contains(&code)))
                .collect();
            links.push(link(
                format!("bedtime_{code}"),
                &split(&days, true),
                &split(&days, false),
                &outcomes,
            ));
        }

        links.retain(|link| link.days_with > 0);
        // 看得出差别的在前，其次记得多的。
        links.sort_by_key(|link| {
            (
                !link.outcomes.iter().any(|outcome| outcome.clear),
                link.outcomes.is_empty(),
                std::cmp::Reverse(link.days_with),
            )
        });
        Ok(DayLinks {
            min_days: MIN_EACH_SIDE,
            links,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(day: i64) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 3, 1).unwrap() + Duration::days(day)
    }

    #[test]
    fn a_real_gap_is_clear_and_noise_is_not() {
        let (delta, low, high) = difference(
            &[70.0, 71.0, 69.0, 72.0, 70.0],
            &[82.0, 80.0, 83.0, 81.0, 82.0],
        );
        assert!((delta + 11.2).abs() < 1e-9);
        assert!(low < delta && delta < high && high < 0.0);
        let (_, low, high) = difference(
            &[70.0, 90.0, 75.0, 85.0, 80.0],
            &[88.0, 72.0, 79.0, 81.0, 83.0],
        );
        assert!(low < 0.0 && high > 0.0);
    }

    #[test]
    fn unlogged_days_are_not_used_as_days_without_it() {
        let db = Database::in_memory().unwrap();
        for i in 0..12 {
            db.conn
                .execute(
                    "INSERT INTO daily_metrics(date, metric, value, unit, source_scope) VALUES(?1, 'sleep_hrv', ?2, 'ms', 'device')",
                    rusqlite::params![d(i).to_string(), if i % 2 == 0 { 40.0 } else { 60.0 }],
                )
                .unwrap();
            if i < 10 {
                db.save_sleep_journal(&crate::storage::sleep_journal::SleepJournalInput {
                    date: d(i).to_string(),
                    behaviors: vec![if i % 2 == 0 { "1" } else { "2" }.into()],
                    mood: None,
                })
                .unwrap();
            }
        }
        let links = db.day_links(d(12)).unwrap().links;
        let alcohol = links.iter().find(|link| link.tag == "bedtime_1").unwrap();
        assert_eq!((alcohol.days_with, alcohol.days_without), (5, 5));
        assert_eq!(alcohol.outcomes.len(), 1);
        assert_eq!(alcohol.outcomes[0].metric, "sleep_hrv");
        assert_eq!(alcohol.outcomes[0].delta, -20.0);
        assert!(alcohol.outcomes[0].clear);
        assert!(
            links.iter().all(|link| link.tag != "late_caffeine"),
            "没记过的不出现"
        );
    }
}

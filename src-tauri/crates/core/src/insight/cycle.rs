//! 经期：自己记哪几天，按以往的间隔推下一次大概什么时候。只存本机。
//!
//! - 隔不超过两天的算同一次；一次的第一天是周期的起点；
//! - 至少记到三次（两个完整周期）才推；间隔不在 15–60 天里的多半是漏记，不拿来算；
//! - 给的是一段日期，不是一天：最近几个周期差多少，范围就有多宽。不能用来避孕或判断怀孕。

use super::anomaly::median;
use crate::models::{error::Result, ZeppBridgeError};
use crate::storage::Database;
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::Serialize;

const SAME_PERIOD_GAP: i64 = 3;
const PLAUSIBLE_DAYS: std::ops::RangeInclusive<i64> = 15..=60;
/// 只看最近这么多个周期：身体会变。
const RECENT_CYCLES: usize = 6;
pub const NEEDED_STARTS: usize = 3;
const WINDOW_HALF: (i64, i64) = (2, 7);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CycleWindow {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CycleLog {
    /// 记过的每一天，从早到晚。
    pub days: Vec<String>,
    /// 记到了几次。
    pub periods: usize,
    pub needed_periods: usize,
    pub usual_cycle_days: Option<i64>,
    pub usual_period_days: Option<i64>,
    /// 今天是这个周期的第几天（离上一次开始不到 60 天才说）。
    pub cycle_day: Option<i64>,
    /// 下一次大概从哪天到哪天之间开始。
    pub next: Option<CycleWindow>,
}

fn build(days: &[NaiveDate], today: NaiveDate) -> CycleLog {
    let mut runs: Vec<(NaiveDate, NaiveDate)> = Vec::new();
    for day in days {
        match runs.last_mut() {
            Some((_, last)) if (*day - *last).num_days() <= SAME_PERIOD_GAP => *last = *day,
            _ => runs.push((*day, *day)),
        }
    }
    let usual = |values: Vec<i64>| -> Option<i64> {
        let mut recent: Vec<f64> = values
            .iter()
            .rev()
            .take(RECENT_CYCLES)
            .map(|value| *value as f64)
            .collect();
        recent.sort_by(f64::total_cmp);
        (!recent.is_empty()).then(|| median(&recent).round() as i64)
    };
    let gaps: Vec<i64> = runs
        .windows(2)
        .map(|pair| (pair[1].0 - pair[0].0).num_days())
        .filter(|gap| PLAUSIBLE_DAYS.contains(gap))
        .collect();
    let cycle = usual(gaps.clone()).filter(|_| gaps.len() + 1 >= NEEDED_STARTS);
    let start = runs.last().map(|(start, _)| *start);
    let cycle_day = start
        .map(|start| (today - start).num_days() + 1)
        .filter(|day| (1..=*PLAUSIBLE_DAYS.end()).contains(day));
    let recent: Vec<i64> = gaps.iter().rev().take(RECENT_CYCLES).copied().collect();
    let spread = match (recent.iter().min(), recent.iter().max()) {
        (Some(least), Some(most)) => (most - least + 1) / 2,
        _ => 0,
    };
    let next = match (start, cycle, cycle_day) {
        (Some(start), Some(cycle), Some(_)) => {
            let middle = start + Duration::days(cycle);
            let half = Duration::days(spread.clamp(WINDOW_HALF.0, WINDOW_HALF.1));
            Some(CycleWindow {
                from: (middle - half).to_string(),
                to: (middle + half).to_string(),
            })
        }
        _ => None,
    };
    CycleLog {
        days: days.iter().map(ToString::to_string).collect(),
        periods: runs.len(),
        needed_periods: NEEDED_STARTS,
        usual_cycle_days: cycle,
        /* 还在来的这一次没完，不算长度。 */
        usual_period_days: usual(
            runs.iter()
                .filter(|(_, last)| (today - *last).num_days() > SAME_PERIOD_GAP)
                .map(|(first, last)| (*last - *first).num_days() + 1)
                .collect(),
        ),
        cycle_day,
        next,
    }
}

impl Database {
    pub fn cycle_log(&self, today: NaiveDate) -> Result<CycleLog> {
        let mut statement = self
            .conn
            .prepare("SELECT date FROM cycle_days ORDER BY date")?;
        let days = statement
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?
            .iter()
            .filter_map(|date| date.parse().ok())
            .collect::<Vec<NaiveDate>>();
        Ok(build(&days, today))
    }

    /// 记上或去掉一天。以后的日子不能记。
    pub fn set_cycle_day(
        &self,
        date: &str,
        on: bool,
        today: NaiveDate,
        now: DateTime<Utc>,
    ) -> Result<()> {
        let day: NaiveDate = date
            .parse()
            .map_err(|_| ZeppBridgeError::ConfigError("日期格式不对".into()))?;
        if day > today {
            return Err(ZeppBridgeError::ConfigError("这一天还没到".into()));
        }
        if on {
            self.conn.execute(
                "INSERT OR IGNORE INTO cycle_days(date, created_at) VALUES(?1, ?2)",
                [day.to_string(), now.to_rfc3339()],
            )?;
        } else {
            self.conn
                .execute("DELETE FROM cycle_days WHERE date = ?1", [day.to_string()])?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    /// 每次五天，中间漏记一天。
    fn periods(starts: &[&str]) -> Vec<NaiveDate> {
        starts
            .iter()
            .flat_map(|start| [0, 1, 3, 4].map(|step| day(start) + Duration::days(step)))
            .collect()
    }

    #[test]
    fn two_cycles_give_a_window_not_a_day() {
        let log = build(
            &periods(&["2026-01-01", "2026-01-29", "2026-02-28"]),
            day("2026-03-10"),
        );
        assert_eq!((log.periods, log.usual_period_days), (3, Some(5)));
        assert_eq!(log.usual_cycle_days, Some(29));
        assert_eq!(log.cycle_day, Some(11));
        assert_eq!(
            log.next,
            Some(CycleWindow {
                from: "2026-03-27".into(),
                to: "2026-03-31".into()
            })
        );
    }

    #[test]
    fn one_cycle_or_a_missed_month_predicts_nothing() {
        let log = build(&periods(&["2026-01-01", "2026-01-29"]), day("2026-02-10"));
        assert_eq!((log.usual_cycle_days, log.next), (None, None));
        let log = build(
            &periods(&["2025-08-01", "2025-08-29", "2026-01-01"]),
            day("2026-01-05"),
        );
        assert_eq!(log.next, None);
    }

    #[test]
    fn a_day_can_be_taken_back_and_tomorrow_cannot_be_logged() {
        let db = Database::in_memory().unwrap();
        let today = day("2026-02-28");
        let now = Utc::now();
        db.set_cycle_day("2026-02-28", true, today, now).unwrap();
        db.set_cycle_day("2026-02-28", true, today, now).unwrap();
        assert_eq!(db.cycle_log(today).unwrap().days, ["2026-02-28"]);
        db.set_cycle_day("2026-02-28", false, today, now).unwrap();
        assert!(db.cycle_log(today).unwrap().days.is_empty());
        assert!(db.set_cycle_day("2026-03-01", true, today, now).is_err());
    }
}

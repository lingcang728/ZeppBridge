//! 状态偏离：最近这一晚的几项身体信号离你的平时有多远。只说偏离，不预测、不诊断。
//!
//! - 主信号三项：夜间静息心率（偏高）、夜间 HRV（偏低）、呼吸率（偏高）；皮温评分、夜间血氧评分只作旁证，
//!   不影响等级，也不当摄氏度 / 百分比用；
//! - z = 离前 28 晚中位数几个波动（算法同 [`super::anomaly`]），每一晚只和它**之前**的晚上比；
//! - 平常；留意 = 1 项主信号偏离，或夜间静息心率连着两晚都高出 1.5 个波动；
//!   明显偏离 = 至少 2 项主信号偏离、其中至少 1 项连着两晚；学习中 = 主信号都不够 14 晚；
//! - 前一天练得重、喝了酒、出差、熬夜：照样给等级，附上「可能有关」的原因，不降级；
//! - 标了「生病中」只是不再在首页提醒（`quiet`），等级照算。

use super::anomaly::{median, robust_spread, BASELINE_DAYS, MIN_DAYS, THRESHOLD};
use crate::models::{error::Result, ZeppBridgeError};
use crate::storage::Database;
use chrono::{DateTime, Datelike, Duration, NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

/// 夜间静息心率连着两晚都高出这么多，单项也算留意。
const RHR_STREAK_Z: f64 = 1.5;
/// 最新一晚要是今天或昨天醒来的，更早的说的不是「现在」。
const FRESH_DAYS: i64 = 1;
/// 比平时晚这么多分钟睡着算熬夜。
const LATE_NIGHT_MINUTES: i64 = 90;
/// 前一天的训练负荷高过最近 28 天里九成的日子，算练得重。
const HEAVY_LOAD_QUANTILE: f64 = 0.9;

struct SignalSpec {
    metric: &'static str,
    /// 往哪边偏才算：+1 偏高，-1 偏低。
    side: f64,
    main: bool,
}

const SIGNALS: [SignalSpec; 5] = [
    SignalSpec {
        metric: "sleep_rhr",
        side: 1.0,
        main: true,
    },
    SignalSpec {
        metric: "sleep_hrv",
        side: -1.0,
        main: true,
    },
    SignalSpec {
        metric: "respiratory_rate",
        side: 1.0,
        main: true,
    },
    SignalSpec {
        metric: "skin_temp_readiness",
        side: -1.0,
        main: false,
    },
    SignalSpec {
        metric: "spo2_night_score",
        side: -1.0,
        main: false,
    },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviationLevel {
    Learning,
    Usual,
    Watch,
    Marked,
}

impl DeviationLevel {
    fn code(self) -> &'static str {
        match self {
            Self::Learning => "learning",
            Self::Usual => "usual",
            Self::Watch => "watch",
            Self::Marked => "marked",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DeviationSignal {
    pub metric: &'static str,
    pub main: bool,
    pub value: f64,
    /// 平时：前 28 晚的中位数。
    pub usual: f64,
    /// 朝着「值得留意」那边偏了几个波动；负数是朝好的那边。
    pub z: f64,
    pub off: bool,
    /// 前一晚也偏。
    pub two_nights: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DeviationStatus {
    pub level: DeviationLevel,
    /// 说的是哪一晚（醒来那天）；学习中而且最近没有读数时是 `None`。
    pub date: Option<NaiveDate>,
    pub signals: Vec<DeviationSignal>,
    /// 主信号里攒得最多的那项有几晚基线，学习中时告诉用户还差几晚。
    pub baseline_nights: usize,
    pub needed_nights: usize,
    /// 可能有关的事：`training_load`、`late_night`、`alcohol`、`late_meal`、`travel`。
    pub reasons: Vec<&'static str>,
    /// 用户标了生病中：首页不再提醒。
    pub quiet: bool,
    /// 这一晚的反馈：`unwell`（确实不舒服）/ `fine`（没事）。
    pub feedback: Option<String>,
    /// 这个月被说「没事」的次数。
    pub false_alarms_this_month: u32,
}

struct NightZ {
    value: f64,
    usual: f64,
    z: f64,
}

fn night_z(points: &[(NaiveDate, f64)], date: NaiveDate, side: f64) -> Option<NightZ> {
    let value = points.iter().find(|(day, _)| *day == date)?.1;
    let mut window = before(points, date);
    if window.len() < MIN_DAYS {
        return None;
    }
    window.sort_by(f64::total_cmp);
    let usual = median(&window);
    Some(NightZ {
        value,
        usual,
        z: side * (value - usual) / robust_spread(&window, usual),
    })
}

/// `date` 之前 28 晚的读数。
fn before(points: &[(NaiveDate, f64)], date: NaiveDate) -> Vec<f64> {
    let from = date - Duration::days(BASELINE_DAYS);
    points
        .iter()
        .filter(|(day, _)| *day >= from && *day < date)
        .map(|(_, value)| *value)
        .collect()
}

/// 每项信号的逐晚读数（和 [`SIGNALS`] 同序）→ 等级、哪一晚、每项的偏离。
fn assess(
    series: &[Vec<(NaiveDate, f64)>],
    today: NaiveDate,
) -> (
    DeviationLevel,
    Option<NaiveDate>,
    Vec<DeviationSignal>,
    usize,
) {
    let mains = || SIGNALS.iter().zip(series).filter(|(spec, _)| spec.main);
    let date = mains()
        .filter_map(|(_, points)| points.last().map(|(day, _)| *day))
        .max()
        .filter(|day| *day >= today - Duration::days(FRESH_DAYS));
    let baseline = mains()
        .map(|(_, points)| before(points, date.unwrap_or(today)).len())
        .max()
        .unwrap_or(0);
    let Some(date) = date else {
        return (DeviationLevel::Learning, None, Vec::new(), baseline);
    };
    let mut rhr_streak = false;
    let signals: Vec<DeviationSignal> = SIGNALS
        .iter()
        .zip(series)
        .filter_map(|(spec, points)| {
            let now = night_z(points, date, spec.side)?;
            let previous =
                night_z(points, date - Duration::days(1), spec.side).map(|night| night.z);
            if spec.metric == "sleep_rhr" {
                rhr_streak = now.z >= RHR_STREAK_Z && previous.is_some_and(|z| z >= RHR_STREAK_Z);
            }
            let off = now.z >= THRESHOLD;
            Some(DeviationSignal {
                metric: spec.metric,
                main: spec.main,
                value: now.value,
                usual: now.usual,
                z: now.z,
                off,
                two_nights: off && previous.is_some_and(|z| z >= THRESHOLD),
            })
        })
        .collect();
    let level = {
        let off: Vec<_> = signals.iter().filter(|s| s.main && s.off).collect();
        if !signals.iter().any(|signal| signal.main) {
            DeviationLevel::Learning
        } else if off.len() >= 2 && off.iter().any(|signal| signal.two_nights) {
            DeviationLevel::Marked
        } else if !off.is_empty() || rhr_streak {
            DeviationLevel::Watch
        } else {
            DeviationLevel::Usual
        }
    };
    (level, Some(date), signals, baseline)
}

impl Database {
    pub fn deviation_status(&self, today: NaiveDate) -> Result<DeviationStatus> {
        let from = today - Duration::days(BASELINE_DAYS + FRESH_DAYS + 2);
        let series = SIGNALS
            .iter()
            .map(|spec| {
                let mut points = self.daily_values(spec.metric, from, today)?;
                points.retain(|(_, value)| *value > 0.0);
                Ok(points)
            })
            .collect::<Result<Vec<_>>>()?;
        let (level, date, signals, baseline_nights) = assess(&series, today);
        let notable = matches!(level, DeviationLevel::Watch | DeviationLevel::Marked);
        Ok(DeviationStatus {
            level,
            date,
            signals,
            baseline_nights,
            needed_nights: MIN_DAYS,
            reasons: match date {
                Some(date) if notable => self.deviation_reasons(date)?,
                _ => Vec::new(),
            },
            quiet: self
                .state_mode_on(today)?
                .is_some_and(|state| state.mode == "sick"),
            feedback: match date {
                Some(date) => self
                    .conn
                    .query_row(
                        "SELECT verdict FROM deviation_feedback WHERE date = ?1",
                        [date.to_string()],
                        |row| row.get(0),
                    )
                    .optional()?,
                None => None,
            },
            false_alarms_this_month: self.conn.query_row(
                "SELECT COUNT(*) FROM deviation_feedback WHERE verdict = 'fine' AND date BETWEEN ?1 AND ?2",
                params![today.with_day(1).unwrap_or(today).to_string(), today.to_string()],
                |row| row.get(0),
            )?,
        })
    }

    /// 那一晚之前发生了什么。只列查得到的，不推断。
    fn deviation_reasons(&self, night: NaiveDate) -> Result<Vec<&'static str>> {
        let eve = night - Duration::days(1);
        let from = night - Duration::days(BASELINE_DAYS);
        let mut reasons = Vec::new();
        let loads = self.daily_values("training_load", from, eve)?;
        if let Some((_, load)) = loads.iter().find(|(day, load)| *day == eve && *load > 0.0) {
            let below = loads.iter().filter(|(_, other)| other < load).count();
            if loads.len() >= MIN_DAYS
                && below as f64 >= HEAVY_LOAD_QUANTILE * (loads.len() - 1) as f64
            {
                reasons.push("training_load");
            }
        }
        // 睡着时刻从正午起算，跨午夜也能比大小。
        let nights = self.main_sleeps(from, night)?;
        let onset = |minutes: u32| i64::from((minutes + 720) % 1440);
        let mut usual: Vec<f64> = nights
            .iter()
            .filter(|each| each.date < night)
            .map(|each| onset(each.onset_minutes) as f64)
            .collect();
        usual.sort_by(f64::total_cmp);
        if let Some(last) = nights.iter().find(|each| each.date == night) {
            if usual.len() >= MIN_DAYS
                && onset(last.onset_minutes) as f64 - median(&usual) >= LATE_NIGHT_MINUTES as f64
            {
                reasons.push("late_night");
            }
        }
        if let Some(entry) = self.sleep_journal_entry(&night.to_string())? {
            for (code, reason) in [("1", "alcohol"), ("5", "late_meal")] {
                if entry.behaviors.iter().any(|behavior| behavior == code) {
                    reasons.push(reason);
                }
            }
        }
        let (start, end) = (eve.to_string(), night.to_string());
        if self
            .list_life_events(Some(&start), Some(&end))?
            .iter()
            .any(|event| event.input.category == "travel")
        {
            reasons.push("travel");
        }
        Ok(reasons)
    }

    /// 「确实不舒服 / 没事」：一晚一条，再点一次改掉；`None` 撤回。
    pub fn save_deviation_feedback(
        &self,
        verdict: Option<&str>,
        today: NaiveDate,
        now: DateTime<Utc>,
    ) -> Result<()> {
        if verdict.is_some_and(|verdict| !["unwell", "fine"].contains(&verdict)) {
            return Err(ZeppBridgeError::ConfigError("不认识的反馈".into()));
        }
        let status = self.deviation_status(today)?;
        let Some(date) = status.date else {
            return Ok(());
        };
        match verdict {
            Some(verdict) => self.conn.execute(
                "INSERT INTO deviation_feedback(date, verdict, level, created_at) VALUES(?1, ?2, ?3, ?4)
                 ON CONFLICT(date) DO UPDATE SET verdict = excluded.verdict, level = excluded.level",
                params![date.to_string(), verdict, status.level.code(), now.to_rfc3339()],
            )?,
            None => self.conn.execute(
                "DELETE FROM deviation_feedback WHERE date = ?1",
                [date.to_string()],
            )?,
        };
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 3, 1).unwrap() + Duration::days(i64::from(day))
    }

    /// 前 `nights` 晚在 `usual` 上下小幅摆动，再接上最后两晚。
    fn steady(nights: u32, usual: f64, last: [f64; 2]) -> Vec<(NaiveDate, f64)> {
        let mut points: Vec<_> = (0..nights)
            .map(|i| (d(i), usual + f64::from(i % 3) - 1.0))
            .collect();
        points.extend([(d(nights), last[0]), (d(nights + 1), last[1])]);
        points
    }

    fn level(rhr: [f64; 2], hrv: [f64; 2], temp: [f64; 2]) -> DeviationLevel {
        let series = [
            steady(20, 50.0, rhr),
            steady(20, 60.0, hrv),
            Vec::new(),
            steady(20, 80.0, temp),
            Vec::new(),
        ];
        assess(&series, d(21)).0
    }

    #[test]
    fn levels_follow_the_rules() {
        let (calm, fine) = ([50.0, 50.0], [60.0, 60.0]);
        let warm = [80.0, 80.0];
        assert_eq!(level(calm, fine, warm), DeviationLevel::Usual);
        assert_eq!(level([50.0, 60.0], fine, warm), DeviationLevel::Watch);
        // 两项都偏，但都只有一晚：还是留意。
        assert_eq!(
            level([50.0, 60.0], [60.0, 45.0], warm),
            DeviationLevel::Watch
        );
        assert_eq!(
            level([60.0, 60.0], [60.0, 45.0], warm),
            DeviationLevel::Marked
        );
        // 好的那边再远也不算；旁证偏了不改变等级。
        assert_eq!(
            level([50.0, 40.0], [60.0, 90.0], warm),
            DeviationLevel::Usual
        );
        assert_eq!(level(calm, fine, [40.0, 40.0]), DeviationLevel::Usual);
    }

    #[test]
    fn a_heart_rate_raised_two_nights_running_is_worth_noticing() {
        // 波动 1.48：高 2.5 是 1.7 个波动，单晚不够 2，连着两晚就提。
        assert_eq!(
            level([50.0, 52.5], [60.0, 60.0], [80.0, 80.0]),
            DeviationLevel::Usual
        );
        assert_eq!(
            level([52.5, 52.5], [60.0, 60.0], [80.0, 80.0]),
            DeviationLevel::Watch
        );
    }

    #[test]
    fn too_few_or_stale_nights_only_say_learning() {
        let short = [
            steady(9, 50.0, [70.0, 70.0]),
            vec![],
            vec![],
            vec![],
            vec![],
        ];
        let (level, date, _, nights) = assess(&short, d(10));
        assert_eq!(
            (level, date, nights),
            (DeviationLevel::Learning, Some(d(10)), 10)
        );
        let stale = [
            steady(20, 50.0, [70.0, 70.0]),
            vec![],
            vec![],
            vec![],
            vec![],
        ];
        assert_eq!(assess(&stale, d(23)).1, None);
    }

    #[test]
    fn reasons_and_feedback_come_from_what_was_recorded() {
        let db = Database::in_memory().unwrap();
        let put = |metric: &str, day: NaiveDate, value: f64| {
            db.conn
                .execute(
                    "INSERT INTO daily_metrics(date, metric, value, unit, source_scope) VALUES(?1, ?2, ?3, '', 'device')",
                    params![day.to_string(), metric, value],
                )
                .unwrap();
        };
        for (day, value) in steady(20, 50.0, [60.0, 60.0]) {
            put("sleep_rhr", day, value);
            put(
                "training_load",
                day,
                if day == d(20) { 300.0 } else { 40.0 },
            );
        }
        db.save_sleep_journal(&crate::storage::sleep_journal::SleepJournalInput {
            date: d(21).to_string(),
            behaviors: vec!["1".into()],
            mood: None,
        })
        .unwrap();
        let status = db.deviation_status(d(21)).unwrap();
        assert_eq!(status.level, DeviationLevel::Watch);
        assert_eq!(status.reasons, ["training_load", "alcohol"]);
        assert!(!status.quiet);
        db.save_deviation_feedback(Some("fine"), d(21), Utc::now())
            .unwrap();
        db.set_state_mode(Some("sick"), d(21)).unwrap();
        let status = db.deviation_status(d(21)).unwrap();
        assert_eq!(status.feedback.as_deref(), Some("fine"));
        assert_eq!(status.false_alarms_this_month, 1);
        assert!(status.quiet);
        assert_eq!(
            status.level,
            DeviationLevel::Watch,
            "生病中只是不提醒，等级照算"
        );
        db.save_deviation_feedback(None, d(21), Utc::now()).unwrap();
        assert_eq!(db.deviation_status(d(21)).unwrap().feedback, None);
    }
}

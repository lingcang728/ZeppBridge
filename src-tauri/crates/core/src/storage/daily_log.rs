//! 今日日记里自己写下的几样：喝了什么（咖啡因、饮水）、心情和一句话、「生病 / 休养」状态。
//!
//! 规矩：
//!
//! - 全部只存本机，不写回 Zepp；
//! - 一杯记的是**那时候算好的**咖啡因毫克数，以后改常量表不会改动旧记录；
//! - 「睡前还剩多少」要随滚轮实时算，由界面算（`src/lib/caffeine.ts`），这里只给出算它要的东西：
//!   前一天起的每一杯、半衰期、平时几点睡着；
//! - 平时几点睡着没有足够的晚上就是 `None`，不猜。

use super::Database;
use crate::insight::body_age::Sex;
use crate::models::{error::Result, ZeppBridgeError};
use chrono::{DateTime, Duration, Local, NaiveDate, Timelike, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

/// 能选的饮品；`custom` 是自己填名字和毫克数的那种。
pub const DRINK_KINDS: [&str; 9] = [
    "americano",
    "latte",
    "espresso",
    "tea",
    "milk_tea",
    "energy",
    "cola",
    "custom",
    "water",
];
const MAX_VOLUME_ML: f64 = 3000.0;
const MAX_CAFFEINE_MG: f64 = 1000.0;
const MAX_NAME_CHARS: usize = 40;
pub const MAX_NOTE_CHARS: usize = 300;

/// 咖啡因半衰期（小时）：成人约 5 小时，个体差得很大，所以能调。
pub const DEFAULT_HALF_LIFE_HOURS: f64 = 5.0;
pub const HALF_LIFE_RANGE: (f64, f64) = (2.0, 10.0);
const WATER_GOAL_RANGE: (f64, f64) = (500.0, 10000.0);
const HALF_LIFE_KEY: &str = "caffeine_half_life_hours";
const WATER_GOAL_KEY: &str = "water_goal_ml";
const WATER_CUPS_KEY: &str = "water_cups_ml";
/// 「点一下记一杯」有几种杯子，每种能定多大。
const WATER_CUPS: usize = 3;
const WATER_CUP_RANGE: (f64, f64) = (50.0, 1500.0);

/// 平时几点睡着：最近这么多天里，至少这么多晚主睡眠的中位数。
const BEDTIME_DAYS: i64 = 28;
const BEDTIME_MIN_NIGHTS: usize = 5;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DrinkInput {
    /// RFC 3339，喝的时刻。
    pub drunk_at: String,
    pub kind: String,
    pub name: Option<String>,
    pub volume_ml: Option<f64>,
    pub caffeine_mg: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Drink {
    pub id: i64,
    pub date: String,
    #[serde(flatten)]
    pub input: DrinkInput,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DayNote {
    pub date: String,
    /// 1 很差 – 5 很好。
    pub mood: Option<u8>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StateMode {
    /// `sick` 或 `rest`。
    pub mode: String,
    pub start_date: String,
    pub end_date: Option<String>,
}

/// 别处记下、日记里只看个数的一天。
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DayValue {
    pub date: String,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DailyLog {
    pub drinks: Vec<Drink>,
    pub notes: Vec<DayNote>,
    /// 当天吃了多少千卡。
    pub intake_kcal: Vec<DayValue>,
    /// 当天力量训练多少分钟。
    pub strength_minutes: Vec<DayValue>,
    pub half_life_hours: f64,
    /// 用户自己定的饮水目标；没定过是 `None`。
    pub water_goal_ml: Option<f64>,
    /// 没定过目标时用多少：EFSA 2010 成年人从饮品摄入的量，女性 1.6 L，其余 2.0 L。
    pub water_goal_default_ml: f64,
    /// 用户自己定的三种杯子各多少毫升；没定过是 `None`。
    pub water_cups_ml: Option<Vec<f64>>,
    /// 资料里填了男性就不显示经期入口。
    pub show_cycle: bool,
    /// 平时几点睡着：本地零点起的分钟数。
    pub usual_bedtime_minutes: Option<u32>,
    /// 现在开着的状态。
    pub state: Option<StateMode>,
}

fn invalid(message: &str) -> ZeppBridgeError {
    ZeppBridgeError::ConfigError(message.into())
}

fn valid_date(date: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| invalid("日期格式不对"))
}

/// 空白当没写；超长的拒绝，不悄悄截断。
fn clean_text(text: Option<&str>, max: usize) -> Result<Option<String>> {
    let text = text.map(str::trim).filter(|text| !text.is_empty());
    if text.is_some_and(|text| text.chars().count() > max) {
        return Err(invalid("文字太长"));
    }
    Ok(text.map(str::to_owned))
}

impl Database {
    /// `from`–`to`（含两端）记过的东西。喝的多给前一天：昨晚那杯今天可能还没代谢完。
    pub fn daily_log(&self, from: &str, to: &str, today: NaiveDate) -> Result<DailyLog> {
        let start = valid_date(from)?;
        let first = start - Duration::days(1);
        let sex = self.body_age_settings()?.sex;
        let end = valid_date(to)?;
        let mut statement = self.conn.prepare(
            "SELECT id, date, drunk_at, kind, name, volume_ml, caffeine_mg FROM drinks
              WHERE date BETWEEN ?1 AND ?2 ORDER BY drunk_at, id",
        )?;
        let drinks = statement
            .query_map(params![first.to_string(), to], |row| {
                Ok(Drink {
                    id: row.get(0)?,
                    date: row.get(1)?,
                    input: DrinkInput {
                        drunk_at: row.get(2)?,
                        kind: row.get(3)?,
                        name: row.get(4)?,
                        volume_ml: row.get(5)?,
                        caffeine_mg: row.get(6)?,
                    },
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut statement = self.conn.prepare(
            "SELECT date, mood, note FROM day_notes WHERE date BETWEEN ?1 AND ?2 ORDER BY date",
        )?;
        let notes = statement
            .query_map(params![from, to], |row| {
                Ok(DayNote {
                    date: row.get(0)?,
                    mood: row.get(1)?,
                    note: row.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(DailyLog {
            drinks,
            notes,
            intake_kcal: self
                .daily_values("intake_calories", start, end)?
                .into_iter()
                .filter(|(_, value)| *value > 0.0)
                .map(|(date, value)| DayValue {
                    date: date.to_string(),
                    value,
                })
                .collect(),
            strength_minutes: self.strength_minutes(start, end)?,
            half_life_hours: self
                .meta_number(HALF_LIFE_KEY)?
                .unwrap_or(DEFAULT_HALF_LIFE_HOURS),
            water_goal_ml: self.meta_number(WATER_GOAL_KEY)?,
            water_goal_default_ml: if sex == Some(Sex::Female) {
                1600.0
            } else {
                2000.0
            },
            water_cups_ml: self
                .get_app_meta(WATER_CUPS_KEY)?
                .and_then(|text| serde_json::from_str(&text).ok()),
            show_cycle: sex != Some(Sex::Male),
            usual_bedtime_minutes: self.usual_bedtime_minutes(today)?,
            state: self.state_mode_on(today)?,
        })
    }

    fn meta_number(&self, key: &str) -> Result<Option<f64>> {
        Ok(self.get_app_meta(key)?.and_then(|text| text.parse().ok()))
    }

    /// 记一杯，返回编号。
    pub fn save_drink(&self, input: &DrinkInput, now: DateTime<Utc>) -> Result<i64> {
        let at = DateTime::parse_from_rfc3339(&input.drunk_at)
            .map_err(|_| invalid("时间格式不对"))?
            .with_timezone(&Utc);
        if !DRINK_KINDS.contains(&input.kind.as_str()) {
            return Err(invalid("不认识的饮品"));
        }
        let volume_ok = input
            .volume_ml
            .is_none_or(|ml| ml.is_finite() && ml > 0.0 && ml <= MAX_VOLUME_ML);
        let caffeine_ok = (0.0..=MAX_CAFFEINE_MG).contains(&input.caffeine_mg);
        if !volume_ok || !caffeine_ok || (input.kind == "water" && input.volume_ml.is_none()) {
            return Err(invalid("饮用量不对"));
        }
        let name = clean_text(input.name.as_deref(), MAX_NAME_CHARS)?;
        self.conn.execute(
            "INSERT INTO drinks(date, drunk_at, kind, name, volume_ml, caffeine_mg, created_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                at.with_timezone(&Local).date_naive().to_string(),
                at.to_rfc3339(),
                input.kind,
                name,
                input.volume_ml,
                input.caffeine_mg,
                now.to_rfc3339()
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn delete_drink(&self, id: i64) -> Result<()> {
        self.conn
            .execute("DELETE FROM drinks WHERE id = ?1", [id])?;
        Ok(())
    }

    /// 存一天的心情和一句话；两样都清空就删掉那一行。
    pub fn save_day_note(
        &self,
        date: &str,
        mood: Option<u8>,
        note: Option<&str>,
        now: DateTime<Utc>,
    ) -> Result<()> {
        valid_date(date)?;
        if mood.is_some_and(|mood| !(1..=5).contains(&mood)) {
            return Err(invalid("不认识的心情"));
        }
        let note = clean_text(note, MAX_NOTE_CHARS)?;
        if mood.is_none() && note.is_none() {
            self.conn
                .execute("DELETE FROM day_notes WHERE date = ?1", [date])?;
            return Ok(());
        }
        self.conn.execute(
            "INSERT INTO day_notes(date, mood, note, updated_at) VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(date) DO UPDATE SET mood = excluded.mood, note = excluded.note,
                updated_at = excluded.updated_at",
            params![date, mood, note, now.to_rfc3339()],
        )?;
        Ok(())
    }

    /// 改半衰期、饮水目标或三种杯子的大小；没给的那项不动。
    pub fn save_daily_settings(
        &self,
        half_life_hours: Option<f64>,
        water_goal_ml: Option<f64>,
        water_cups_ml: Option<&[f64]>,
    ) -> Result<()> {
        let (low, high) = WATER_CUP_RANGE;
        if water_cups_ml.is_some_and(|cups| {
            cups.len() != WATER_CUPS || !cups.iter().all(|ml| (low..=high).contains(ml))
        }) {
            return Err(invalid("数值超出范围"));
        }
        for (key, value, (low, high)) in [
            (HALF_LIFE_KEY, half_life_hours, HALF_LIFE_RANGE),
            (WATER_GOAL_KEY, water_goal_ml, WATER_GOAL_RANGE),
        ] {
            let Some(value) = value else { continue };
            if !(low..=high).contains(&value) {
                return Err(invalid("数值超出范围"));
            }
            self.set_app_meta(key, &value.to_string())?;
        }
        if let Some(cups) = water_cups_ml {
            self.set_app_meta(WATER_CUPS_KEY, &serde_json::to_string(cups)?)?;
        }
        Ok(())
    }

    /// 平时几点睡着（中位数）。跨午夜的时刻从正午起算，免得 23:50 和 0:10 平均成中午。
    fn usual_bedtime_minutes(&self, today: NaiveDate) -> Result<Option<u32>> {
        let mut minutes: Vec<u32> = self
            .main_sleeps(today - Duration::days(BEDTIME_DAYS), today)?
            .into_iter()
            .map(|night| (night.onset_minutes + 720) % 1440)
            .collect();
        if minutes.len() < BEDTIME_MIN_NIGHTS {
            return Ok(None);
        }
        minutes.sort_unstable();
        Ok(Some((minutes[minutes.len() / 2] + 720) % 1440))
    }

    /// 一段日期里每天醒来的主睡眠（当天最长、至少 3 小时的那段），按日期从早到晚。
    pub(crate) fn main_sleeps(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<MainNight>> {
        let mut statement = self.conn.prepare(
            "SELECT date(end_time, 'localtime') AS day, start_time, score, MAX(duration_minutes)
               FROM sleep_sessions_shown
              WHERE duration_minutes >= ?3 AND date(end_time, 'localtime') BETWEEN ?1 AND ?2
              GROUP BY day ORDER BY day",
        )?;
        let rows = statement.query_map(
            params![
                from.to_string(),
                to.to_string(),
                super::sleep_journal::MAIN_SLEEP_MIN_MINUTES
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<f64>>(2)?,
                    row.get::<_, f64>(3)?,
                ))
            },
        )?;
        let mut nights = Vec::new();
        for row in rows {
            let (date, start, score, minutes) = row?;
            let (Ok(date), Ok(start)) = (valid_date(&date), DateTime::parse_from_rfc3339(&start))
            else {
                continue;
            };
            let start = start.with_timezone(&Local);
            nights.push(MainNight {
                date,
                onset_minutes: start.hour() * 60 + start.minute(),
                score: score.filter(|score| *score > 0.0),
                minutes,
            });
        }
        Ok(nights)
    }

    /// 有力量训练的日子和分钟数，按日期从早到晚。
    pub(crate) fn strength_minutes(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<DayValue>> {
        let mut statement = self.conn.prepare(
            "SELECT date(start_time, 'localtime') AS day,
                    SUM(MAX(0, (julianday(end_time) - julianday(start_time)) * 1440))
               FROM workouts_visible
              WHERE COALESCE(workout_type_override, workout_type) LIKE '%strength%'
                AND date(start_time, 'localtime') BETWEEN ?1 AND ?2
              GROUP BY day ORDER BY day",
        )?;
        let rows = statement.query_map([from.to_string(), to.to_string()], |row| {
            Ok(DayValue {
                date: row.get(0)?,
                value: row.get::<_, Option<f64>>(1)?.unwrap_or(0.0),
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// `date` 那天开着的状态（生病 / 休养）。年龄估算和提醒据此暂停。
    pub fn state_mode_on(&self, date: NaiveDate) -> Result<Option<StateMode>> {
        Ok(self
            .conn
            .query_row(
                "SELECT mode, start_date, end_date FROM state_modes
                  WHERE start_date <= ?1 AND (end_date IS NULL OR end_date >= ?1)
                  ORDER BY id DESC LIMIT 1",
                [date.to_string()],
                |row| {
                    Ok(StateMode {
                        mode: row.get(0)?,
                        start_date: row.get(1)?,
                        end_date: row.get(2)?,
                    })
                },
            )
            .optional()?)
    }

    /// 从今天起换成 `mode`；`None` 是回到平常。昨天为止的那段留着，今天才开的直接撤掉。
    pub fn set_state_mode(&self, mode: Option<&str>, today: NaiveDate) -> Result<()> {
        if mode.is_some_and(|mode| !["sick", "rest"].contains(&mode)) {
            return Err(invalid("不认识的状态"));
        }
        let current = self.state_mode_on(today)?;
        if current.as_ref().map(|state| state.mode.as_str()) == mode {
            return Ok(());
        }
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "DELETE FROM state_modes WHERE end_date IS NULL AND start_date >= ?1",
            [today.to_string()],
        )?;
        transaction.execute(
            "UPDATE state_modes SET end_date = ?1 WHERE end_date IS NULL",
            [(today - Duration::days(1)).to_string()],
        )?;
        if let Some(mode) = mode {
            transaction.execute(
                "INSERT INTO state_modes(mode, start_date) VALUES(?1, ?2)",
                params![mode, today.to_string()],
            )?;
        }
        transaction.commit()?;
        Ok(())
    }

    /// 每次运动的本地日期、分钟数和平均心率；没有平均心率的不在里面。
    pub(crate) fn workout_heart_rate_averages(
        &self,
        from: NaiveDate,
        to: NaiveDate,
    ) -> Result<Vec<(NaiveDate, f64, f64)>> {
        let mut statement = self.conn.prepare(
            "SELECT date(start_time, 'localtime') AS day,
                    (julianday(end_time) - julianday(start_time)) * 1440, avg_hr
               FROM workouts_visible
              WHERE avg_hr > 0 AND end_time > start_time
                AND date(start_time, 'localtime') BETWEEN ?1 AND ?2",
        )?;
        let rows = statement
            .query_map([from.to_string(), to.to_string()], |row| {
                Ok((row.get::<_, String>(0)?, row.get(1)?, row.get(2)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows
            .into_iter()
            .filter_map(|(date, minutes, average)| {
                Some((valid_date(&date).ok()?, minutes, average))
            })
            .collect())
    }

    /// 一项每日指标，每天一个值：合并值优先，没有才取最大——和首页卡、图表同一条规则。按日期从早到晚。
    pub(crate) fn daily_values(
        &self,
        metric: &str,
        from: NaiveDate,
        to: NaiveDate,
    ) -> Result<Vec<(NaiveDate, f64)>> {
        let mut statement = self.conn.prepare(
            "SELECT date, COALESCE(MAX(CASE WHEN source_scope = 'user_fused' THEN value END), MAX(value))
               FROM daily_metrics
              WHERE metric = ?1 AND date BETWEEN ?2 AND ?3 GROUP BY date ORDER BY date",
        )?;
        let rows = statement
            .query_map(params![metric, from.to_string(), to.to_string()], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Option<f64>>(1)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows
            .into_iter()
            .filter_map(|(date, value)| {
                Some((
                    valid_date(&date).ok()?,
                    value.filter(|value| value.is_finite())?,
                ))
            })
            .collect())
    }
}

/// 一晚主睡眠里这几处要用的东西。
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct MainNight {
    /// 醒来那天。
    pub date: NaiveDate,
    /// 睡着的本地时刻，零点起的分钟数。
    pub onset_minutes: u32,
    /// 睡了多久（分钟）。
    pub minutes: f64,
    pub score: Option<f64>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn day(text: &str) -> NaiveDate {
        valid_date(text).unwrap()
    }

    fn at(date: &str, hour: u32, minute: u32) -> String {
        Local
            .from_local_datetime(&day(date).and_hms_opt(hour, minute, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc)
            .to_rfc3339()
    }

    fn cup(when: String, kind: &str, ml: Option<f64>, mg: f64) -> DrinkInput {
        DrinkInput {
            drunk_at: when,
            kind: kind.into(),
            name: None,
            volume_ml: ml,
            caffeine_mg: mg,
        }
    }

    #[test]
    fn a_cup_lands_on_its_local_day_and_the_day_before_comes_along() {
        let db = Database::in_memory().unwrap();
        let now = Utc::now();
        db.save_drink(
            &cup(at("2026-01-09", 23, 30), "tea", Some(250.0), 55.0),
            now,
        )
        .unwrap();
        let id = db
            .save_drink(
                &cup(at("2026-01-10", 0, 20), "water", Some(300.0), 0.0),
                now,
            )
            .unwrap();
        db.save_drink(
            &cup(at("2026-01-08", 9, 0), "latte", Some(300.0), 99.0),
            now,
        )
        .unwrap();
        let log = db
            .daily_log("2026-01-10", "2026-01-10", day("2026-01-10"))
            .unwrap();
        let days: Vec<&str> = log.drinks.iter().map(|d| d.date.as_str()).collect();
        assert_eq!(days, ["2026-01-09", "2026-01-10"]);
        assert_eq!(log.half_life_hours, 5.0);
        assert_eq!(log.water_goal_ml, None);
        db.delete_drink(id).unwrap();
        let log = db
            .daily_log("2026-01-10", "2026-01-10", day("2026-01-10"))
            .unwrap();
        assert_eq!(log.drinks.len(), 1);
    }

    #[test]
    fn nonsense_is_refused() {
        let db = Database::in_memory().unwrap();
        let now = Utc::now();
        for bad in [
            cup("昨天".into(), "tea", Some(250.0), 55.0),
            cup(at("2026-01-09", 9, 0), "soup", Some(250.0), 0.0),
            cup(at("2026-01-09", 9, 0), "tea", Some(-1.0), 55.0),
            cup(at("2026-01-09", 9, 0), "custom", None, f64::NAN),
            cup(at("2026-01-09", 9, 0), "water", None, 0.0),
        ] {
            assert!(db.save_drink(&bad, now).is_err(), "{bad:?}");
        }
        assert!(db.save_day_note("2026-01-09", Some(6), None, now).is_err());
        assert!(db
            .save_day_note("2026-01-09", None, Some(&"长".repeat(301)), now)
            .is_err());
        assert!(db.save_daily_settings(Some(0.0), None, None).is_err());
        for bad in [
            &[200.0, 330.0][..],
            &[200.0, 330.0, 9.0],
            &[200.0, f64::NAN, 500.0],
        ] {
            assert!(db.save_daily_settings(None, None, Some(bad)).is_err());
        }
        assert!(db.set_state_mode(Some("busy"), day("2026-01-09")).is_err());
    }

    #[test]
    fn cup_sizes_are_remembered_without_touching_the_goal() {
        let db = Database::in_memory().unwrap();
        db.save_daily_settings(None, Some(2500.0), None).unwrap();
        let read = || {
            db.daily_log("2026-01-09", "2026-01-09", day("2026-01-09"))
                .unwrap()
        };
        assert_eq!(read().water_cups_ml, None);
        db.save_daily_settings(None, None, Some(&[180.0, 350.0, 750.0]))
            .unwrap();
        assert_eq!(read().water_cups_ml, Some(vec![180.0, 350.0, 750.0]));
        assert_eq!(read().water_goal_ml, Some(2500.0));
    }

    #[test]
    fn a_cleared_note_leaves_nothing_behind() {
        let db = Database::in_memory().unwrap();
        let now = Utc::now();
        db.save_day_note("2026-01-09", Some(4), Some("  跑得很舒服 "), now)
            .unwrap();
        let read = || {
            db.daily_log("2026-01-09", "2026-01-09", day("2026-01-09"))
                .unwrap()
                .notes
        };
        assert_eq!(read()[0].note.as_deref(), Some("跑得很舒服"));
        db.save_day_note("2026-01-09", None, Some("  "), now)
            .unwrap();
        assert!(read().is_empty());
    }

    #[test]
    fn the_usual_bedtime_survives_midnight_and_needs_enough_nights() {
        let db = Database::in_memory().unwrap();
        for (index, (date, hour, minute)) in [
            ("2026-01-02", 23, 50),
            ("2026-01-04", 0, 10),
            ("2026-01-04", 23, 40),
            ("2026-01-06", 0, 20),
            ("2026-01-06", 23, 55),
        ]
        .into_iter()
        .enumerate()
        {
            if index == 4 {
                assert_eq!(db.usual_bedtime_minutes(day("2026-01-08")).unwrap(), None);
            }
            let start = at(date, hour, minute);
            let end = DateTime::parse_from_rfc3339(&start).unwrap() + Duration::hours(7);
            db.conn
                .execute(
                    "INSERT INTO sleep_sessions(sleep_id, start_time, end_time, duration_minutes, deep_minutes, light_minutes, rem_minutes, awake_minutes, source_scope)
                     VALUES(?1, ?2, ?3, 420, 90, 240, 90, 0, 'device')",
                    params![format!("n{index}"), start, end.to_rfc3339()],
                )
                .unwrap();
        }
        assert_eq!(
            db.usual_bedtime_minutes(day("2026-01-08")).unwrap(),
            Some(23 * 60 + 55)
        );
    }

    #[test]
    fn a_state_keeps_the_days_it_covered() {
        let db = Database::in_memory().unwrap();
        let mode = |date: &str| db.state_mode_on(day(date)).unwrap().map(|state| state.mode);
        db.set_state_mode(Some("sick"), day("2026-01-05")).unwrap();
        db.set_state_mode(Some("rest"), day("2026-01-08")).unwrap();
        assert_eq!(mode("2026-01-07").as_deref(), Some("sick"));
        assert_eq!(mode("2026-01-08").as_deref(), Some("rest"));
        // 同一天点错了又点回平常：不留一段空记录。
        db.set_state_mode(None, day("2026-01-08")).unwrap();
        assert_eq!(mode("2026-01-08"), None);
        assert_eq!(mode("2026-01-06").as_deref(), Some("sick"));
    }
}

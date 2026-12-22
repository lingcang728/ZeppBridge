//! 身体年龄的取数、设置，和血检的存取。算法在 [`crate::insight::body_age`]。
//!
//! 设置和血检是用户自己填的，只存在本机，随「带走我的一切」导出。

use super::ai_export::utc_bounds_or_unbounded;
use super::payload::decode_raw_payload;
use super::strength_progress::IS_STRENGTH;
use super::*;
use crate::insight::body_age::contract::{VO2MAX_STALE_DAYS, WINDOWS};
use crate::insight::body_age::phenoage::{phenoage, LabValues};
use crate::insight::body_age::series::{
    add_main_sleep, add_worn_slots, sleep_regularity, slot_of, SleepSpan, WornSlots,
};
use crate::insight::body_age::{
    age_on, as_of, evaluate, BodyAgeReport, BodyAgeSettings, Factor, Observations, Sex,
};
use chrono::Datelike;

/// 夜里醒着的一段：起、止。
type AwakeSpan = (DateTime<Utc>, DateTime<Utc>);

/// 保存时不收的原因，界面按 [`Self::code`] 出文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BodyAgeRejected {
    /// 出生年月不对，或者在以后。
    Birth,
    /// 时间窗口不是 30 / 90 / 180。
    Window,
    /// 血检日期不对，或者在以后。
    LabDate,
    /// 血检数值超出可信范围，多半是单位填错。
    LabRange,
}

impl BodyAgeRejected {
    pub fn code(self) -> &'static str {
        match self {
            Self::Birth => "err.body_age.birth",
            Self::Window => "err.body_age.window",
            Self::LabDate => "err.body_age.lab_date",
            Self::LabRange => "err.body_age.lab_range",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BloodTest {
    pub id: i64,
    pub drawn_on: String,
    pub values: LabValues,
    /// 抽血那天的实际年龄；没填出生年月就是空。
    pub actual_age: Option<f64>,
    /// 不在 20–84 岁就是空。
    pub blood_age: Option<f64>,
}

fn parse_day(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
}

/// 盖住本地日 [start, end) 的 UTC 界，两头各宽一天，走时间索引用；精确的分日在后面按本地日历做。
fn utc_bounds(start: NaiveDate, end: NaiveDate) -> (String, String) {
    utc_bounds_or_unbounded(&start.to_string(), &(end - Duration::days(1)).to_string())
}

/// 本地零点。夏令时正好跳过零点的地方，退回按 UTC 零点。
fn local_midnight(day: NaiveDate) -> DateTime<Utc> {
    let midnight = day.and_time(chrono::NaiveTime::MIN);
    midnight
        .and_local_timezone(Local)
        .earliest()
        .map_or_else(|| midnight.and_utc(), |at| at.to_utc())
}

impl Database {
    pub fn body_age_settings(&self) -> Result<BodyAgeSettings> {
        Ok(self.body_age_settings_row()?.0)
    }

    fn body_age_settings_row(&self) -> Result<(BodyAgeSettings, Option<NaiveDate>)> {
        let row = self
            .conn
            .query_row(
                "SELECT birth_month, sex, window_days, excluded, strength_confirmed, recalculated_on
                   FROM body_age_settings WHERE id = 1",
                [],
                |row| {
                    let text = |value: Option<String>| value.map(serde_json::Value::String);
                    let sex: Option<Sex> = text(row.get(1)?)
                        .and_then(|value| serde_json::from_value(value).ok());
                    let settings = BodyAgeSettings {
                        birth_month: row.get(0)?,
                        sex,
                        window_days: row.get(2)?,
                        excluded: serde_json::from_str(&row.get::<_, String>(3)?)
                            .unwrap_or_default(),
                        strength_confirmed: row.get(4)?,
                    };
                    let recalculated: Option<String> = row.get(5)?;
                    Ok((settings, recalculated.as_deref().and_then(parse_day)))
                },
            )
            .optional()?;
        Ok(row.unwrap_or_default())
    }

    /// 存设置，并从今天起重算（到下个周一为止按今天算）。
    pub fn save_body_age_settings(
        &self,
        settings: &BodyAgeSettings,
        today: NaiveDate,
    ) -> Result<std::result::Result<(), BodyAgeRejected>> {
        if let Some(birth) = &settings.birth_month {
            if birth.len() != 7 || age_on(birth, today).is_none() {
                return Ok(Err(BodyAgeRejected::Birth));
            }
        }
        if !WINDOWS.contains(&settings.window_days) {
            return Ok(Err(BodyAgeRejected::Window));
        }
        let mut excluded = settings.excluded.clone();
        excluded.sort();
        excluded.dedup();
        let sex = settings
            .sex
            .map(|sex| serde_json::to_value(sex).map_err(ZeppBridgeError::from))
            .transpose()?;
        self.conn.execute(
            "INSERT INTO body_age_settings(id, birth_month, sex, window_days, excluded,
                 strength_confirmed, recalculated_on, updated_at)
             VALUES(1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET birth_month = excluded.birth_month, sex = excluded.sex,
                 window_days = excluded.window_days, excluded = excluded.excluded,
                 strength_confirmed = excluded.strength_confirmed,
                 recalculated_on = excluded.recalculated_on, updated_at = excluded.updated_at",
            params![
                settings.birth_month,
                sex.as_ref().and_then(|value| value.as_str()),
                settings.window_days,
                serde_json::to_string(&excluded)?,
                settings.strength_confirmed,
                today.to_string(),
                Utc::now().to_rfc3339(),
            ],
        )?;
        Ok(Ok(()))
    }

    /// 今天看到的身体年龄。数字每周一更新，或从最近一次重算那天起。
    pub fn body_age_report(&self, today: NaiveDate) -> Result<BodyAgeReport> {
        let (mut settings, recalculated_on) = self.body_age_settings_row()?;
        // 用户在「参与分析」里关掉的指标，这里同样不用。
        for metric in self.excluded_metrics()? {
            let factor = match metric.as_str() {
                "sleep_score" | "sleep_duration" => Factor::Sleep,
                "steps" => Factor::Steps,
                "pai_total" | "pai_daily" => Factor::Aerobic,
                "vo2max" => Factor::Vo2max,
                "resting_hr" => Factor::RestingHr,
                _ => continue,
            };
            if !settings.excluded.contains(&factor) {
                settings.excluded.push(factor);
            }
        }
        let end = self.outside_state_mode(as_of(today, recalculated_on), recalculated_on)?;
        let observations = self.body_age_observations(&settings, end)?;
        Ok(evaluate(&observations, &settings, end))
    }

    /// 生病、休养期间不跟着每周更新：退回到那段开始之前的那一次。期间自己点了重算的，照重算那天算。
    fn outside_state_mode(
        &self,
        mut end: NaiveDate,
        recalculated_on: Option<NaiveDate>,
    ) -> Result<NaiveDate> {
        while recalculated_on != Some(end) {
            let Some(start) = self
                .state_mode_on(end)?
                .and_then(|mode| parse_day(&mode.start_date))
            else {
                break;
            };
            end = as_of(start - Duration::days(1), recalculated_on);
        }
        Ok(end)
    }

    fn body_age_observations(
        &self,
        settings: &BodyAgeSettings,
        end: NaiveDate,
    ) -> Result<Observations> {
        let start = end - Duration::days(i64::from(settings.window_days));
        let last = end - Duration::days(1);
        let mut out = Observations::default();

        let worn = self.worn_slots(start, end)?;
        let sleeps = self.body_age_sleep_spans(start, end)?;
        add_worn_slots(&mut out.days, &worn, &Local);
        add_main_sleep(&mut out.days, &sleeps, &worn, &Local);
        out.regularity =
            sleep_regularity(&sleeps, &worn, local_midnight(start), local_midnight(end));

        let daily = |metric: &str, from: NaiveDate| -> Result<Vec<(NaiveDate, f64)>> {
            Ok(self
                .daily_metric_points(metric, None, &from.to_string(), &last.to_string())?
                .into_iter()
                .filter_map(|point| Some((parse_day(&point.date)?, point.value)))
                .collect())
        };
        for (date, value) in daily("steps", start)? {
            out.days.entry(date).or_default().steps = Some(value);
        }
        for (date, value) in daily("pai_medium_zone_minutes", start)? {
            out.days.entry(date).or_default().moderate_minutes = Some(value);
        }
        for (date, value) in daily("pai_high_zone_minutes", start)? {
            out.days.entry(date).or_default().vigorous_minutes = Some(value);
        }
        // 睡眠汇总里的静息心率优先；那天没有，才用手表自报的（和静息心率图同一条规则）。
        for metric in ["device_resting_hr", "resting_hr"] {
            for (date, value) in daily(metric, start)?.into_iter().filter(|p| p.1 > 0.0) {
                out.days.entry(date).or_default().resting_hr = Some(value);
            }
        }
        out.vo2max = daily("vo2max", end - Duration::days(VO2MAX_STALE_DAYS))?
            .into_iter()
            .filter(|(_, value)| *value > 0.0)
            .collect();
        // 更早有过读数：界面要说「读数太旧」，而不是「从来没有」。
        if out.vo2max.is_empty() {
            out.vo2max = daily("vo2max", end - Duration::days(3650))?
                .into_iter()
                .rfind(|(_, value)| *value > 0.0)
                .into_iter()
                .collect();
        }

        let (from, to) = utc_bounds(start, end);
        let mut statement = self.conn.prepare(&format!(
            "SELECT date(w.start_time, 'localtime'),
                    (julianday(w.end_time) - julianday(w.start_time)) * 1440.0
               FROM workouts_visible w
              WHERE {IS_STRENGTH} AND w.start_time >= ?1 AND w.start_time < ?2
              ORDER BY w.start_time"
        ))?;
        let rows = statement.query_map([from, to], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
        })?;
        for row in rows {
            let (date, minutes) = row?;
            // 忘了按结束的那种（超过 4 小时）只按 4 小时计。
            if let Some(date) = parse_day(&date).filter(|_| minutes > 0.0) {
                out.strength.push((date, minutes.min(240.0)));
            }
        }
        Ok(out)
    }

    /// 有心率样本的半小时格。先在库里按 10 分钟去重（时刻的前 15 个字符），索引内完成，不把几十万个样本搬出来。
    fn worn_slots(&self, start: NaiveDate, end: NaiveDate) -> Result<WornSlots> {
        let (from, to) = utc_bounds(start, end);
        let mut statement = self.conn.prepare(
            "SELECT DISTINCT substr(timestamp, 1, 15) FROM metric_samples
              WHERE metric = 'heart_rate' AND timestamp >= ?1 AND timestamp < ?2",
        )?;
        let rows = statement.query_map([from, to], |row| row.get::<_, String>(0))?;
        let mut slots = WornSlots::new();
        for row in rows {
            if let Ok(at) = DateTime::parse_from_rfc3339(&format!("{}0:00+00:00", row?)) {
                slots.insert(slot_of(at.to_utc()));
            }
        }
        Ok(slots)
    }

    fn body_age_sleep_spans(&self, start: NaiveDate, end: NaiveDate) -> Result<Vec<SleepSpan>> {
        let (from, to) = utc_bounds(start, end);
        let parse = |value: &str| {
            DateTime::parse_from_rfc3339(value)
                .ok()
                .map(|at| at.to_utc())
        };
        let mut awake: HashMap<String, Vec<AwakeSpan>> = HashMap::new();
        let mut statement = self.conn.prepare(
            "SELECT t.sleep_id, t.start_time, t.end_time
               FROM sleep_stages t JOIN sleep_sessions_shown s ON s.sleep_id = t.sleep_id
              WHERE t.stage = 'awake' AND s.end_time >= ?1 AND s.end_time < ?2",
        )?;
        let rows = statement.query_map([&from, &to], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, from, to) = row?;
            if let Some(span) = parse(&from).zip(parse(&to)) {
                awake.entry(id).or_default().push(span);
            }
        }
        let mut statement = self.conn.prepare(
            "SELECT sleep_id, start_time, end_time, duration_minutes
               FROM sleep_sessions_shown
              WHERE end_time >= ?1 AND end_time < ?2 ORDER BY start_time",
        )?;
        let rows = statement.query_map([&from, &to], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, f64>(3)?,
            ))
        })?;
        let mut spans = Vec::new();
        for row in rows {
            let (id, start, end, asleep_minutes) = row?;
            if let Some((start, end)) = parse(&start).zip(parse(&end)) {
                spans.push(SleepSpan {
                    start,
                    end,
                    asleep_minutes,
                    awake: awake.remove(&id).unwrap_or_default(),
                });
            }
        }
        Ok(spans)
    }

    /// 出生年份的建议值：最近一条 PAI 报文里的年龄倒推，可能差一岁，必须由用户确认。
    /// 报文里也有性别编号，但没有资料证实 0 / 1 各指什么，所以不预填。
    pub fn body_age_birth_year_hint(&self) -> Result<Option<i32>> {
        let mut statement = self.conn.prepare(
            "SELECT payload, payload_zip, start_utc FROM raw_records
              WHERE stream = 'wellness' AND source_key LIKE '%pai%'
              ORDER BY start_utc DESC LIMIT 5",
        )?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            // 解不开的一条不该挡住设置页：跳过，看下一条。
            let Ok(text) = decode_raw_payload(row.get(0)?, row.get(1)?) else {
                continue;
            };
            let received: String = row.get(2)?;
            let Some(year) = received.get(..4).and_then(|y| y.parse::<i32>().ok()) else {
                continue;
            };
            let age = serde_json::from_str::<serde_json::Value>(&text)
                .ok()
                .and_then(|payload| latest_age(&payload));
            if let Some(age) = age {
                return Ok(Some(year - age));
            }
        }
        Ok(None)
    }

    /// 全部血检，新的在前。
    pub fn blood_tests(&self) -> Result<Vec<BloodTest>> {
        let birth = self.body_age_settings()?.birth_month;
        let mut statement = self.conn.prepare(
            "SELECT id, drawn_on, albumin_g_l, creatinine_umol_l, glucose_mmol_l, crp_mg_l,
                    lymphocyte_pct, mcv_fl, rdw_pct, alp_u_l, wbc_10e9_l
               FROM body_age_labs ORDER BY drawn_on DESC",
        )?;
        let rows = statement.query_map([], |row| {
            let drawn_on: String = row.get(1)?;
            let values = LabValues {
                albumin_g_l: row.get(2)?,
                creatinine_umol_l: row.get(3)?,
                glucose_mmol_l: row.get(4)?,
                crp_mg_l: row.get(5)?,
                lymphocyte_pct: row.get(6)?,
                mcv_fl: row.get(7)?,
                rdw_pct: row.get(8)?,
                alp_u_l: row.get(9)?,
                wbc_10e9_l: row.get(10)?,
            };
            let actual_age = birth
                .as_deref()
                .zip(parse_day(&drawn_on))
                .and_then(|(birth, day)| age_on(birth, day));
            Ok(BloodTest {
                id: row.get(0)?,
                drawn_on,
                blood_age: actual_age.and_then(|age| phenoage(&values, age)),
                values,
                actual_age,
            })
        })?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(Into::into)
    }

    /// 记一次血检；同一天再记一次就是改那一次。
    pub fn save_blood_test(
        &self,
        drawn_on: &str,
        values: &LabValues,
        today: NaiveDate,
    ) -> Result<std::result::Result<(), BodyAgeRejected>> {
        let Some(day) = parse_day(drawn_on).filter(|day| *day <= today && day.year() >= 1950)
        else {
            return Ok(Err(BodyAgeRejected::LabDate));
        };
        if !values.plausible() {
            return Ok(Err(BodyAgeRejected::LabRange));
        }
        self.conn.execute(
            "INSERT OR REPLACE INTO body_age_labs(drawn_on, albumin_g_l, creatinine_umol_l,
                 glucose_mmol_l, crp_mg_l, lymphocyte_pct, mcv_fl, rdw_pct, alp_u_l, wbc_10e9_l,
                 updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                day.to_string(),
                values.albumin_g_l,
                values.creatinine_umol_l,
                values.glucose_mmol_l,
                values.crp_mg_l,
                values.lymphocyte_pct,
                values.mcv_fl,
                values.rdw_pct,
                values.alp_u_l,
                values.wbc_10e9_l,
                Utc::now().to_rfc3339(),
            ],
        )?;
        Ok(Ok(()))
    }

    pub fn delete_blood_test(&self, id: i64) -> Result<bool> {
        Ok(self
            .conn
            .execute("DELETE FROM body_age_labs WHERE id = ?1", [id])?
            > 0)
    }
}

/// 一份 PAI 报文里最后一条带的年龄；数字和字符串两种写法都有。
fn latest_age(payload: &serde_json::Value) -> Option<i32> {
    let mut latest: Option<(f64, i32)> = None;
    let number = |value: &serde_json::Value| {
        value
            .as_f64()
            .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
    };
    let mut pending = vec![payload];
    while let Some(value) = pending.pop() {
        match value {
            serde_json::Value::Array(items) => pending.extend(items),
            serde_json::Value::Object(object) => {
                let age = object.get("age").and_then(number).map(|age| age as i32);
                if let Some(age) = age.filter(|age| (10..=100).contains(age)) {
                    let at = object.get("timestamp").and_then(number).unwrap_or(0.0);
                    if latest.is_none_or(|(seen, _)| at >= seen) {
                        latest = Some((at, age));
                    }
                }
                pending.extend(object.values());
            }
            _ => {}
        }
    }
    latest.map(|(_, age)| age)
}

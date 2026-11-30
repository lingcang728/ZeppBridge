//! 信匣里的第一封来信：第一次同步完成、库里有了数据之后寄一封，一库一封。
//!
//! 和每周来信一样是写下那一刻的快照：只存事实码和数值，句子由界面按语言写；没有的事实就不出现，
//! 不补 0，不和任何人群比较，也不下结论。升级上来的老库不寄（迁移 v56 在库里记一笔 `skipped`）。
//!
//! 运动按类型给次数、距离、时长，归到「跑步 / 骑行……」哪一类由界面的 `sportOf` 定，这里不另写一份分类。

use super::*;
use crate::insight::suggest::{DURATION_S, EFFECTIVE_TYPE};
use crate::storage::{FIRST_LETTER_META_KEY, FIRST_LETTER_SKIPPED};

/// 第一封来信的 `period_key`：表里这一列唯一，所以一库只可能有一封。
pub const FIRST_LETTER_PERIOD_KEY: &str = "first";
/// 近一段取多少天（和胶囊快照同一个窗口）。
pub const FIRST_LETTER_RECENT_DAYS: i64 = SNAPSHOT_DAYS;
/// 近 28 天和更早各至少要有这么多天的读数才摆在一起（和周报的基线同一条下限）。
const MIN_DAYS: usize = weekly::MIN_BASELINE_DAYS as usize;
/// 静息心率、HRV 的历史最多往回看多少天。
const MAX_HISTORY_DAYS: i64 = 3650;

/// 某一种运动一共练了多少。距离没有记录就是 `None`。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FirstLetterSport {
    pub workout_type: String,
    pub count: i64,
    pub distance_m: Option<f64>,
    pub duration_s: i64,
    /// 最近一次的开始时间；次数一样时界面拿它排先后。
    pub last_start: String,
}

/// 近 28 天的平均睡眠（每晚取主睡眠那一段）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FirstLetterSleep {
    pub average_min: f64,
    pub nights: i64,
}

/// 近 28 天和更早的日均。两边都够天数才有这一项。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FirstLetterChange {
    pub metric: String,
    pub unit: String,
    pub recent: f64,
    pub recent_days: i64,
    pub earlier: f64,
    pub earlier_days: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FirstLetterWorkout {
    pub workout_id: String,
    pub workout_type: String,
    /// 本地日。
    pub date: String,
    pub distance_m: Option<f64>,
    pub duration_s: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FirstLetter {
    /// 写下那天（本地日）。
    pub today: String,
    pub earliest_day: String,
    /// 最早那天到写下那天一共几天（和界面别处的本机覆盖天数同一个算法）。
    pub covered_days: i64,
    /// 写下时本机只有官方授权取来的数据。
    pub official_only: bool,
    /// 次数多的在前。
    #[serde(default)]
    pub sports: Vec<FirstLetterSport>,
    #[serde(default)]
    pub sleep: Option<FirstLetterSleep>,
    #[serde(default)]
    pub changes: Vec<FirstLetterChange>,
    #[serde(default)]
    pub last_workout: Option<FirstLetterWorkout>,
}

impl FirstLetter {
    /// 用户排除的指标在读出时去掉（恢复参与分析后会回来）。
    pub(super) fn strip(&mut self, keep: impl Fn(&str) -> bool) {
        self.changes.retain(|change| keep(&change.metric));
        if !keep("sleep_duration") {
            self.sleep = None;
        }
    }
}

impl Database {
    /// 第一封来信该寄就寄。不寄的几种：寄过了；老库（迁移时标了跳过）；还没完成过一次云端同步；
    /// 同步过了但库里一天数据都没有（有了再寄）。返回这次有没有寄。
    pub fn ensure_first_letter(&self, today: NaiveDate, now: DateTime<Utc>) -> Result<bool> {
        let sent: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM data_letters WHERE period_key = ?1)",
            [FIRST_LETTER_PERIOD_KEY],
            |row| row.get(0),
        )?;
        if sent
            || self.get_app_meta(FIRST_LETTER_META_KEY)?.as_deref() == Some(FIRST_LETTER_SKIPPED)
            || self.cloud_sync_metadata()?.0.is_none()
        {
            return Ok(false);
        }
        let Some(letter) = self.first_letter(today)? else {
            return Ok(false);
        };
        let added = self.conn.execute(
            "INSERT OR IGNORE INTO data_letters(kind, period_key, written_at, body)
             VALUES('first', ?1, ?2, ?3)",
            params![
                FIRST_LETTER_PERIOD_KEY,
                now.to_rfc3339(),
                serde_json::to_string(&letter)?
            ],
        )?;
        Ok(added > 0)
    }

    fn first_letter(&self, today: NaiveDate) -> Result<Option<FirstLetter>> {
        let coverage = self.local_coverage(today)?;
        let Some(earliest_day) = coverage.earliest_day else {
            return Ok(None);
        };
        let start = saturating_days_before(today, FIRST_LETTER_RECENT_DAYS - 1);
        let nights: Vec<f64> = self
            .main_nights(start, today)?
            .into_iter()
            .map(|(_, minutes, _)| minutes)
            .collect();
        Ok(Some(FirstLetter {
            today: today.to_string(),
            earliest_day,
            covered_days: coverage.covered_days,
            official_only: self.only_official_records()?,
            sports: self.first_letter_sports(today)?,
            sleep: mean(&nights).map(|value| FirstLetterSleep {
                average_min: round1(value),
                nights: nights.len() as i64,
            }),
            changes: self.first_letter_changes(today)?,
            last_workout: self.first_letter_last_workout(today)?,
        }))
    }

    fn only_official_records(&self) -> Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM raw_records WHERE provider = ?1)
                AND NOT EXISTS(SELECT 1 FROM raw_records WHERE provider <> ?1)",
            [crate::official::fetch::PROVIDER],
            |row| row.get(0),
        )?)
    }

    fn first_letter_sports(&self, today: NaiveDate) -> Result<Vec<FirstLetterSport>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {EFFECTIVE_TYPE} AS type, COUNT(*),
                    SUM(CASE WHEN distance_meters > 0 THEN distance_meters END),
                    SUM(MAX(COALESCE({DURATION_S}, 0), 0)), MAX(start_time) AS last_start
               FROM workouts_visible
              WHERE date(start_time, 'localtime') <= ?1
              GROUP BY type ORDER BY COUNT(*) DESC, last_start DESC"
        ))?;
        let rows = statement.query_map([today.to_string()], |row| {
            Ok(FirstLetterSport {
                workout_type: row.get(0)?,
                count: row.get(1)?,
                distance_m: row.get::<_, Option<f64>>(2)?.map(round1),
                duration_s: row.get(3)?,
                last_start: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    fn first_letter_last_workout(&self, today: NaiveDate) -> Result<Option<FirstLetterWorkout>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT workout_id, {EFFECTIVE_TYPE}, date(start_time, 'localtime'),
                            distance_meters, {DURATION_S}
                       FROM workouts_visible
                      WHERE date(start_time, 'localtime') <= ?1
                      ORDER BY start_time DESC LIMIT 1"
                ),
                [today.to_string()],
                |row| {
                    Ok(FirstLetterWorkout {
                        workout_id: row.get(0)?,
                        workout_type: row.get(1)?,
                        date: row.get(2)?,
                        distance_m: row.get::<_, Option<f64>>(3)?.filter(|m| *m > 0.0),
                        duration_s: row.get::<_, Option<i64>>(4)?.unwrap_or(0).max(0),
                    })
                },
            )
            .optional()?)
    }

    /// 静息心率、HRV：近 28 天的日均和更早的日均，取的是首页和各自那一页画的同一条曲线。
    fn first_letter_changes(&self, today: NaiveDate) -> Result<Vec<FirstLetterChange>> {
        let series = self.metric_series(&["resting_hr".into(), "hrv".into()], MAX_HISTORY_DAYS)?;
        let split = saturating_days_before(today, FIRST_LETTER_RECENT_DAYS - 1);
        let mut changes = Vec::new();
        for line in &series {
            let (mut recent, mut earlier) = (Vec::new(), Vec::new());
            for (date, value) in dated_points(line) {
                if date > today || !value.is_finite() {
                    continue;
                }
                if date >= split {
                    recent.push(value);
                } else {
                    earlier.push(value);
                }
            }
            if recent.len() < MIN_DAYS || earlier.len() < MIN_DAYS {
                continue;
            }
            if let (Some(now), Some(before)) = (mean(&recent), mean(&earlier)) {
                changes.push(FirstLetterChange {
                    metric: line.metric.clone(),
                    unit: line.unit.clone(),
                    recent: round1(now),
                    recent_days: recent.len() as i64,
                    earlier: round1(before),
                    earlier_days: earlier.len() as i64,
                });
            }
        }
        Ok(changes)
    }
}

//! 已有明细的运动，在云端改过以后重拉那一场（最近 `DETAIL_REFRESH_DAYS` 天）。
//!
//! 信号是运动列表里的 `updateTime`（见 `Normalizer::workout_change_marks`）。每场记两个值：
//! 列表上最近一次看到的，和存下明细时列表上的；两个不同就是改过。第一次见到、手里已经有明细的，
//! 把当前值记成基线，不重拉。账放在 `app_meta` 的一个键里，过了窗口的项随手清掉。
use super::detail_queue::DetailQueueItem;
use super::*;
use crate::contract::DETAIL_REFRESH_DAYS;
use crate::normalizer::WorkoutChangeMark;

const MARKS_KEY: &str = "workout_detail_marks_v1";
/// 一次没成以后隔多久再试；连着 [`MAX_WORKOUT_DETAIL_ATTEMPTS`] 次都没成就隔
/// [`WORKOUT_DETAIL_ATTEMPT_DECAY`]。
const RETRY_AFTER: Duration = Duration::hours(1);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Mark {
    start: DateTime<Utc>,
    /// 列表上最近一次看到的修改时间。
    listed: i64,
    /// 存下手里这份明细时，列表上的修改时间。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    detail: Option<i64>,
    #[serde(default)]
    attempts: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    retry_after: Option<DateTime<Utc>>,
}

type Marks = std::collections::BTreeMap<String, Mark>;

impl Database {
    fn detail_marks(&self) -> Result<Marks> {
        Ok(self
            .get_app_meta(MARKS_KEY)?
            .and_then(|value| serde_json::from_str(&value).ok())
            .unwrap_or_default())
    }

    fn edit_detail_marks(&self, edit: impl FnOnce(&mut Marks) -> Result<()>) -> Result<()> {
        let before = self.detail_marks()?;
        let mut marks = before.clone();
        edit(&mut marks)?;
        if marks != before {
            self.set_app_meta(MARKS_KEY, &serde_json::to_string(&marks)?)?;
        }
        Ok(())
    }

    /// 记下这一次列表里看到的修改时间。不发请求。
    pub fn note_workout_change_marks(
        &self,
        seen: &[WorkoutChangeMark],
        now: DateTime<Utc>,
    ) -> Result<()> {
        if seen.is_empty() {
            return Ok(());
        }
        let cutoff = now - Duration::days(DETAIL_REFRESH_DAYS);
        self.edit_detail_marks(|marks| {
            marks.retain(|_, mark| mark.start >= cutoff);
            for item in seen.iter().filter(|item| item.start >= cutoff) {
                let mark = marks.entry(item.workout_id.clone()).or_insert(Mark {
                    start: item.start,
                    listed: item.updated,
                    detail: None,
                    attempts: 0,
                    retry_after: None,
                });
                if mark.listed != item.updated {
                    mark.listed = item.updated;
                    mark.attempts = 0;
                    mark.retry_after = None;
                }
                if mark.detail.is_none() && self.has_legacy_workout_detail(&item.workout_id)? {
                    mark.detail = Some(item.updated);
                }
            }
            Ok(())
        })
    }

    /// 这一场的明细刚存好：和列表上的修改时间对齐。
    pub fn settle_workout_detail_mark(&self, workout_id: &str) -> Result<()> {
        self.edit_detail_marks(|marks| {
            if let Some(mark) = marks.get_mut(workout_id) {
                mark.detail = Some(mark.listed);
                mark.attempts = 0;
                mark.retry_after = None;
            }
            Ok(())
        })
    }

    /// 重拉没成：旧明细照留，过一阵再试。
    pub fn defer_workout_detail_refresh(&self, workout_id: &str, now: DateTime<Utc>) -> Result<()> {
        self.edit_detail_marks(|marks| {
            if let Some(mark) = marks.get_mut(workout_id) {
                mark.attempts += 1;
                let wait = if mark.attempts < MAX_WORKOUT_DETAIL_ATTEMPTS {
                    RETRY_AFTER
                } else {
                    WORKOUT_DETAIL_ATTEMPT_DECAY
                };
                mark.retry_after = Some(now + wait);
            }
            Ok(())
        })
    }

    /// 改过、该重拉的运动，新的在前。只认手里有读得懂的高级通道明细的；隐藏的、导入的不算。
    pub fn pending_detail_refreshes(
        &self,
        limit: usize,
        now: DateTime<Utc>,
    ) -> Result<Vec<DetailQueueItem>> {
        let cutoff = now - Duration::days(DETAIL_REFRESH_DAYS);
        let mut due: Vec<(String, Mark)> = self
            .detail_marks()?
            .into_iter()
            .filter(|(_, mark)| {
                mark.start >= cutoff
                    && mark.detail.is_some_and(|detail| detail != mark.listed)
                    && mark.retry_after.is_none_or(|at| at <= now)
            })
            .collect();
        due.sort_by_key(|(_, mark)| std::cmp::Reverse(mark.start));
        let mut items = Vec::new();
        for (workout_id, mark) in due {
            if items.len() >= limit {
                break;
            }
            let row: Option<(String, String)> = self
                .conn
                .query_row(
                    "SELECT w.zepp_source, w.start_time FROM workouts_visible w
                     WHERE w.workout_id = ?1 AND NULLIF(TRIM(w.zepp_source), '') IS NOT NULL
                       AND NOT EXISTS(SELECT 1 FROM workout_imports i WHERE i.workout_id = w.workout_id)
                       AND EXISTS(SELECT 1 FROM raw_records r WHERE r.stream = 'workout_detail'
                            AND r.source_key = 'workout_detail:' || w.workout_id || ':' || w.zepp_source
                            AND NOT EXISTS(SELECT 1 FROM raw_quarantine q WHERE q.raw_record_id = r.id))",
                    [&workout_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            if let Some((source, start_time)) = row {
                items.push(DetailQueueItem {
                    workout_id,
                    source,
                    start_time,
                    status: "pending".into(),
                    attempts: mark.attempts,
                    retry_after: mark.retry_after.map(|at| at.to_rfc3339()),
                    supplement: false,
                });
            }
        }
        Ok(items)
    }

    /// 重拉回来的明细能不能顶替手里这份：解得开、是同一场、手里有的那几类（采样各列、
    /// 轨迹、圈、逐组）它也有。报文按键整份替换，所以要在落库之前判断。
    pub fn detail_can_replace_stored(
        &self,
        workout_id: &str,
        payload: &serde_json::Value,
    ) -> Result<bool> {
        if crate::normalizer::payload_is_explicitly_empty(payload) {
            return Ok(false);
        }
        let Ok(fresh) = decode_workout_detail(
            payload,
            self.workout_end_time(workout_id)?,
            self.workout_distance_meters(workout_id)?,
        ) else {
            return Ok(false);
        };
        let Some(stored) = self.decode_cloud_detail(workout_id)? else {
            return Ok(false);
        };
        let kept = content_kinds(&stored)
            .into_iter()
            .zip(content_kinds(&fresh))
            .all(|(had, has)| has || !had);
        Ok(fresh.track_id == stored.track_id && kept)
    }
}

/// 一份明细里各类内容有没有。采样按列看有没有数值：只剩运动编号的空壳也能解出一排没有数值的采样。
fn content_kinds(detail: &DecodedWorkout) -> [bool; 10] {
    let any = |has: fn(&crate::decoder::WorkoutSample) -> bool| detail.samples.iter().any(has);
    [
        any(|s| s.heart_rate.is_some()),
        any(|s| s.speed.is_some() || s.pace.is_some()),
        any(|s| s.cadence.is_some()),
        any(|s| s.altitude_m.is_some()),
        any(|s| s.distance_m.is_some()),
        any(|s| s.power_watts.is_some()),
        any(|s| s.ground_contact_ms.is_some()),
        !detail.route.is_empty(),
        !detail.laps.is_empty(),
        !detail.strength_sets.is_empty(),
    ]
}

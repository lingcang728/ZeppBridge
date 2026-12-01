//! 饮食记录的合并：从所有留存的 food 报文得出「现在有效的条目」和每天的摄入合计。
//!
//! 一个当地日的餐可能分在两份报文里（抓取窗口按 UTC 每 7 天切一片，边界跟着「现在」
//! 走；云端又按 UTC 日分桶），所以日合计不能由单份报文产出：后写的那份会拿自己的
//! 部分和盖掉整天（#176）。报文只产出条目，合计在这里从全部留存报文算，同步、
//! 修订号重放和逐条列表走的是同一套合并。
//!
//! 合并规则：报文从新到旧看，**以日桶为单位**，新快照替换旧快照。
//!
//! - 同一份报文的同一个桶里的条目全部保留，不按 `foodLogId` 去重：一次拍照识别出的
//!   几样食物是否共用一个 id 没有真实报文能证实，按 id 去重会吞掉同餐的其他食物。
//! - 旧快照里的条目，只要新快照也含有这个桶，就以新快照为准：改过的、删掉的都不会
//!   从旧快照里复活。唯一的例外见 [`NewerBucket::supersedes`]。
//! - 桶换了归属（比如换了时区）时，编号、名称、时间全同的旧条目不再算一遍。
//! - 新报文里**没有**这个桶不算删除：桶可能只是落在窗口外面。

use super::*;
use crate::normalizer::{FoodBucket, FoodRecord, FOOD_INTAKE_METRICS};
use std::collections::HashSet;

/// 报文窗口和条目日期之间最多差多少天：当地日与 UTC 日差一天，日桶再差一天，留一天余量。
pub(super) const WINDOW_PADDING_DAYS: i64 = 3;

/// 窗口终点离拉取时间不到这么久，就当它一直取到拉取那一刻（重拉同样的内容只刷新
/// 拉取时间，窗口终点不跟着走）。提前记的、还没到点的餐也归它管。
const OPEN_ENDED_HOURS: i64 = 24;

/// 一条现在有效的饮食记录。
struct LiveFood {
    record: FoodRecord,
    bucket: String,
    raw_id: i64,
}

/// 留存的 food 报文合并之后的样子。
struct FoodMerge {
    live: Vec<LiveFood>,
    /// 参与合并的报文。合计行若指向这之外的报文，不能因为「没看到」就删。
    loaded: HashSet<i64>,
}

/// 一份报文请求的时间段。
#[derive(Clone, Copy)]
struct SnapshotWindow {
    start: DateTime<Utc>,
    end: DateTime<Utc>,
    open_ended: bool,
}

impl SnapshotWindow {
    fn covers(&self, at: DateTime<Utc>) -> bool {
        at >= self.start && (self.open_ended || at < self.end)
    }
}

/// 更新的报文对一个桶说过什么。
#[derive(Default)]
struct NewerBucket {
    /// `None` = 窗口读不出来，按管得着全部处理。
    windows: Vec<Option<SnapshotWindow>>,
    ids: HashSet<String>,
}

impl NewerBucket {
    /// 有编号、时间又在新快照请求窗口之外的旧条目留着：万一云端按窗口裁掉了桶里的
    /// 餐，「新快照没有它」就不是删除。新快照里有同一个编号的，仍以新快照为准。
    fn supersedes(&self, record: &FoodRecord) -> bool {
        let Some(id) = &record.entry.food_log_id else {
            return true;
        };
        if self.ids.contains(id) {
            return true;
        }
        self.windows.iter().any(|window| match (window, record.at) {
            (Some(window), Some(at)) => window.covers(at),
            _ => true,
        })
    }
}

pub(super) fn is_food_key(source_key: &str) -> bool {
    source_key.starts_with("wellness:food:")
}

fn utc(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|value| value.with_timezone(&Utc))
}

/// 同一条记录的身份，只用来认「同一条出现在两个桶里」。没有编号的不参与。
fn copy_identity(record: &FoodRecord) -> Option<(String, Option<String>, Option<String>)> {
    let entry = &record.entry;
    Some((
        entry.food_log_id.clone()?,
        entry.food_name.clone(),
        entry.mealtime.clone(),
    ))
}

impl Database {
    /// Meal details from retained food payloads, newest snapshot first. The same
    /// merge produces the daily totals, so the list and the totals agree.
    pub fn food_entries(&self, days: i64) -> Result<Vec<FoodEntry>> {
        let end = Local::now().date_naive();
        let start = end - Duration::days(days.clamp(1, 1825) - 1);
        let merged = self.merge_food(Some((start, end)), None)?;
        let (start, end) = (start.to_string(), end.to_string());
        let mut entries: Vec<FoodEntry> = merged
            .live
            .into_iter()
            .filter(|food| food.record.listed)
            .map(|food| food.record.entry)
            .filter(|entry| entry.date >= start && entry.date <= end)
            .collect();
        entries.sort_by(|a, b| {
            b.date
                .cmp(&a.date)
                .then_with(|| b.mealtime.cmp(&a.mealtime))
        });
        Ok(entries)
    }

    /// 写完一份 food 报文之后：重算它可能涉及的每一天。
    ///
    /// 范围是报文的窗口（前后各放一天当地日的偏差）加上它自己条目的日期。窗口也要算
    /// 进来：同一个键原地覆盖时，旧内容里有、新内容里没有的那一天同样要重算。
    pub(super) fn refresh_food_days_after(&self, raw_id: i64, record: &RawRecord) -> Result<()> {
        let mut first = record.start_utc.date_naive() - Duration::days(1);
        let mut last = record.end_utc.unwrap_or(record.start_utc).date_naive() + Duration::days(1);
        let batch = Normalizer::normalize_wellness(&record.source_key, &record.payload);
        for food in batch.food.iter().flat_map(|bucket| &bucket.records) {
            if let Ok(date) = NaiveDate::parse_from_str(&food.entry.date, "%Y-%m-%d") {
                first = first.min(date);
                last = last.max(date);
            }
        }
        self.refresh_food_days(Some((first, last)), Some(raw_id))
    }

    /// 从留存的报文重算 `intake_*`。`range` 为 `None` 时是全部日期（重放收尾用）。
    pub(super) fn refresh_food_days(
        &self,
        range: Option<(NaiveDate, NaiveDate)>,
        always: Option<i64>,
    ) -> Result<()> {
        let FoodMerge { mut live, loaded } = self.merge_food(range, always)?;
        let (first, last) = match range {
            Some((first, last)) => (first.to_string(), last.to_string()),
            None => (String::new(), "9999-12-31".into()),
        };
        // 相加的次序固定下来，重跑得到的是同一个浮点数。
        live.sort_by_cached_key(|food| {
            let entry = &food.record.entry;
            (
                entry.date.clone(),
                food.bucket.clone(),
                entry.mealtime.clone(),
                format!("{:?}", entry.nutrients),
            )
        });
        // (日期, 指标) → 合计与贡献了它的报文。
        let mut totals: BTreeMap<(String, &'static str), (f64, BTreeSet<i64>)> = BTreeMap::new();
        for food in &live {
            let entry = &food.record.entry;
            if entry.date < first || entry.date > last {
                continue;
            }
            for (metric, _) in FOOD_INTAKE_METRICS {
                if let Some(value) = entry.nutrients.get(metric) {
                    let total = totals.entry((entry.date.clone(), metric)).or_default();
                    total.0 += value;
                    total.1.insert(food.raw_id);
                }
            }
        }

        let mut changed = false;
        for (metric, unit) in FOOD_INTAKE_METRICS {
            let mut stored: BTreeMap<String, (i64, f64, Option<i64>)> = BTreeMap::new();
            {
                let mut stmt = self.conn.prepare_cached(
                    "SELECT id, date, value, raw_record_id FROM daily_metrics
                     WHERE metric = ?1 AND unit = ?2 AND source_scope = ?3 AND device_id IS NULL
                       AND import_batch_id IS NULL AND date >= ?4 AND date <= ?5",
                )?;
                let scope = SourceScope::UserFused;
                let mut rows = stmt.query(params![metric, unit, scope.as_str(), first, last])?;
                while let Some(row) = rows.next()? {
                    stored.insert(row.get(1)?, (row.get(0)?, row.get(2)?, row.get(3)?));
                }
            }
            for ((date, _), (value, raws)) in totals.iter().filter(|((_, name), _)| *name == metric)
            {
                // 数没变、指向的报文也还在出这一天：不重写，免得每次同步都换一遍指向。
                if stored.remove(date).is_some_and(|(_, old, raw_id)| {
                    (old - value).abs() < 1e-6 && raw_id.is_some_and(|id| raws.contains(&id))
                }) {
                    continue;
                }
                self.insert_daily_metric_with_raw(
                    &DailyMetric {
                        date: date.clone(),
                        metric: metric.to_string(),
                        value: *value,
                        unit: unit.to_string(),
                        source_scope: SourceScope::UserFused,
                        device_id: None,
                    },
                    raws.last().copied(),
                )?;
                changed = true;
            }
            // 这一天已经没有有效条目了。只删「产出它的报文这次也看过」的行：报文不在
            // 手上（导入的、别的来源的）就没有资格说它不该存在。
            for (id, _, raw_id) in stored.into_values() {
                if raw_id.is_some_and(|raw_id| loaded.contains(&raw_id)) {
                    self.conn
                        .execute("DELETE FROM daily_metrics WHERE id = ?1", [id])?;
                    changed = true;
                }
            }
        }
        if changed {
            note_content_change();
        }
        Ok(())
    }

    /// 合并留存的 food 报文。`range` 限定只看窗口挨着这段日期的报文；`always` 那份
    /// 不论窗口都算进来。
    fn merge_food(
        &self,
        range: Option<(NaiveDate, NaiveDate)>,
        always: Option<i64>,
    ) -> Result<FoodMerge> {
        let (first, last) = match range {
            Some((first, last)) => (
                (first - Duration::days(WINDOW_PADDING_DAYS)).to_string(),
                (last + Duration::days(WINDOW_PADDING_DAYS)).to_string(),
            ),
            None => (String::new(), "9999-12-31".into()),
        };
        let mut stmt = self.conn.prepare_cached(
            "SELECT id, source_key, start_utc, end_utc, fetched_at, payload, payload_zip
             FROM raw_records
             WHERE stream = 'wellness' AND source_key GLOB 'wellness:food:*'
               AND ((start_utc <= ?2 AND COALESCE(end_utc, start_utc) >= ?1) OR id = ?3)
             ORDER BY fetched_at DESC, id DESC",
        )?;
        let mut rows = stmt.query(params![first, last, always.unwrap_or(-1)])?;
        let mut merged = FoodMerge {
            live: Vec::new(),
            loaded: HashSet::new(),
        };
        let mut newer: HashMap<String, NewerBucket> = HashMap::new();
        let mut copies = HashSet::new();
        while let Some(row) = rows.next()? {
            let raw_id: i64 = row.get(0)?;
            let source_key: String = row.get(1)?;
            let start = utc(&row.get::<_, String>(2)?);
            let end = row.get::<_, Option<String>>(3)?.as_deref().and_then(utc);
            let fetched = utc(&row.get::<_, String>(4)?);
            let payload = decode_raw_payload(row.get(5)?, row.get(6)?).and_then(|text| {
                serde_json::from_str::<serde_json::Value>(&text)
                    .map_err(|error| ZeppBridgeError::ParseError(error.to_string()))
            });
            // 读不出来的报文另有隔离记录，不能让它挡住其余的日子。
            let payload = match payload {
                Ok(payload) => payload,
                Err(error) => {
                    tracing::warn!("food 报文 {raw_id} 读不出来，合并时跳过: {error}");
                    continue;
                }
            };
            merged.loaded.insert(raw_id);
            let window = start.zip(end).map(|(start, end)| SnapshotWindow {
                start,
                end,
                open_ended: match fetched {
                    Some(fetched) => end + Duration::hours(OPEN_ENDED_HOURS) >= fetched,
                    None => true,
                },
            });
            let mut ids: HashMap<String, HashSet<String>> = HashMap::new();
            let mut seen = Vec::new();
            for FoodBucket { key, records } in
                Normalizer::normalize_wellness(&source_key, &payload).food
            {
                let bucket_ids = ids.entry(key.clone()).or_default();
                for record in records {
                    bucket_ids.extend(record.entry.food_log_id.clone());
                    let identity = copy_identity(&record);
                    let replaced = newer
                        .get(&key)
                        .is_some_and(|bucket| bucket.supersedes(&record));
                    let moved = identity
                        .as_ref()
                        .is_some_and(|identity| copies.contains(identity));
                    seen.extend(identity);
                    if !replaced && !moved {
                        merged.live.push(LiveFood {
                            record,
                            bucket: key.clone(),
                            raw_id,
                        });
                    }
                }
            }
            // 到这份报文看完才登记：同一份报文里的条目互不取代。
            for (key, ids) in ids {
                let bucket = newer.entry(key).or_default();
                bucket.windows.push(window);
                bucket.ids.extend(ids);
            }
            copies.extend(seen);
        }
        Ok(merged)
    }
}

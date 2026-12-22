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
//!
//! 自己在 ZeppBridge 里记的（[`super::food_local`]）也在 [`Database::merge_food`] 里并进来，和 Zepp
//! 的条目不自动去重：两边都列出、都标来源，用户可以隐藏其中一条。合计行里云端、本机各占多少
//! 另记在 `food_day_parts`：云端的报文过了保留期就算不出来了，那一部分只能照原值留着。

use super::*;
use crate::normalizer::{FoodBucket, FoodRecord, FOOD_INTAKE_METRICS};
use sha2::{Digest, Sha256};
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
    /// 本机条目没有报文。
    raw_id: Option<i64>,
    /// 用户隐藏了：不进列表，也不进合计。
    hidden: bool,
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

/// Zepp 条目在本机的编号，隐藏时用。只认身份、不看数值：云端改了热量，隐藏仍然有效。
fn cloud_entry_key(record: &FoodRecord, bucket: &str, seen: &mut HashMap<String, usize>) -> String {
    let entry = &record.entry;
    let identity = [
        entry.food_log_id.as_deref().unwrap_or(bucket),
        entry.food_name.as_deref().unwrap_or_default(),
        entry.food_text.as_deref().unwrap_or_default(),
        entry.mealtime.as_deref().unwrap_or(&entry.date),
    ]
    .join("\u{1f}");
    let key = format!(
        "zepp:{}",
        &hex::encode(Sha256::digest(identity.as_bytes()))[..24]
    );
    // 同一餐里一模一样的两份各有各的编号，隐藏一份不会带走另一份。
    let nth = seen.entry(key.clone()).or_default();
    *nth += 1;
    match *nth {
        1 => key,
        n => format!("{key}#{n}"),
    }
}

/// 库里的一行日合计：(行号, 值, 报文)。
type StoredIntake = (i64, f64, Option<i64>);

/// 某一天的饮食：条目（含隐藏的）和按这些条目算出的合计。
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodDay {
    pub date: String,
    pub items: Vec<FoodDayItem>,
    /// 库里那一行日合计。没有任何读数的指标不出现，不写 0。
    pub totals: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodDayItem {
    pub entry: FoodEntry,
    pub hidden: bool,
    /// 自己记的那条的完整内容（按一份计的数、份数、来源）；Zepp 的条目为空。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local: Option<food_local::FoodLocalEntry>,
}

impl Database {
    /// 某一天吃了什么，按进食时间排。
    pub fn food_day(&self, date: NaiveDate) -> Result<FoodDay> {
        let day = date.to_string();
        let mut items = Vec::new();
        for food in self.merge_food(Some((date, date)), None)?.live {
            if !food.record.listed || food.record.entry.date != day {
                continue;
            }
            let key = food.record.entry.entry_key.as_deref();
            let local = match key.and_then(food_local::parse_local_key) {
                Some(id) => self.food_local_entry(id)?,
                None => None,
            };
            items.push(FoodDayItem {
                entry: food.record.entry,
                hidden: food.hidden,
                local,
            });
        }
        items.sort_by(|a, b| a.entry.mealtime.cmp(&b.entry.mealtime));
        let mut totals = BTreeMap::new();
        for (metric, unit) in FOOD_INTAKE_METRICS {
            let value: Option<f64> = self
                .conn
                .query_row(
                    "SELECT value FROM daily_metrics WHERE date = ?1 AND metric = ?2 AND unit = ?3
                       AND source_scope = ?4 AND device_id IS NULL AND import_batch_id IS NULL",
                    params![day, metric, unit, SourceScope::UserFused.as_str()],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(value) = value {
                totals.insert(metric.to_string(), value);
            }
        }
        Ok(FoodDay {
            date: day,
            items,
            totals,
        })
    }

    /// 隐藏一条（列表和合计都不算它），或者放回来。返回它有没有变。
    pub fn set_food_hidden(&self, date: NaiveDate, key: &str, hidden: bool) -> Result<bool> {
        let day = date.to_string();
        let known = self
            .merge_food(Some((date, date)), None)?
            .live
            .iter()
            .any(|food| {
                food.record.entry.date == day && food.record.entry.entry_key.as_deref() == Some(key)
            });
        if !known {
            return Ok(false);
        }
        let transaction = self.conn.unchecked_transaction()?;
        let changed = if hidden {
            self.conn.execute(
                "INSERT OR IGNORE INTO food_hidden(entry_key, date, hidden_at) VALUES(?1, ?2, ?3)",
                params![key, day, Utc::now().to_rfc3339()],
            )?
        } else {
            self.conn
                .execute("DELETE FROM food_hidden WHERE entry_key = ?1", [key])?
        };
        self.refresh_food_days(Some((date, date)), None)?;
        transaction.commit()?;
        Ok(changed > 0)
    }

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
            .filter(|food| food.record.listed && !food.hidden)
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
        // (日期, 指标) → 云端合计与贡献了它的报文；本机合计。
        let mut cloud: BTreeMap<(String, &'static str), (f64, BTreeSet<i64>)> = BTreeMap::new();
        let mut local: BTreeMap<(String, &'static str), f64> = BTreeMap::new();
        for food in &live {
            let entry = &food.record.entry;
            if food.hidden || entry.date < first || entry.date > last {
                continue;
            }
            for (metric, _) in FOOD_INTAKE_METRICS {
                let Some(value) = entry.nutrients.get(metric) else {
                    continue;
                };
                let key = (entry.date.clone(), metric);
                match food.raw_id {
                    Some(raw_id) => {
                        let total = cloud.entry(key).or_default();
                        total.0 += value;
                        total.1.insert(raw_id);
                    }
                    None => *local.entry(key).or_default() += value,
                }
            }
        }

        let mut changed = false;
        for (metric, unit) in FOOD_INTAKE_METRICS {
            let stored = self.stored_intake(metric, unit, &first, &last)?;
            let parts = self.stored_intake_parts(metric, &first, &last)?;
            let of_metric =
                |(date, name): &(String, &'static str)| (*name == metric).then(|| date.clone());
            let dates: BTreeSet<String> = cloud
                .keys()
                .filter_map(of_metric)
                .chain(local.keys().filter_map(of_metric))
                .chain(stored.keys().cloned())
                .chain(parts.keys().cloned())
                .collect();
            for date in dates {
                let key = (date.clone(), metric);
                let row = stored.get(&date);
                let old_raw = row.and_then(|(_, _, raw_id)| *raw_id);
                let part = parts.get(&date);
                // 云端那一份：这次合得出来就用合出来的；产出它的报文这次看过、却没有它，就是删了；
                // 报文不在手上（过了保留期、别处导入的），没有资格说它不该存在，照原值留着。
                let (cloud_value, raw_id) = match cloud.get(&key) {
                    Some((value, raws)) => (
                        Some(*value),
                        // 指向的报文还在出这一天就不换，免得每次同步都换一遍指向。
                        old_raw
                            .filter(|id| raws.contains(id))
                            .or_else(|| raws.last().copied()),
                    ),
                    None if old_raw.is_some_and(|id| loaded.contains(&id)) => (None, None),
                    None => (
                        match part {
                            Some((cloud, _)) => *cloud,
                            None => row.map(|(_, value, _)| *value),
                        },
                        old_raw,
                    ),
                };
                let local_value = local.get(&key).copied();
                changed |= self.write_intake_part(
                    &date,
                    metric,
                    unit,
                    part,
                    local_value.map(|value| (cloud_value, value)),
                )?;
                let total = match (cloud_value, local_value) {
                    (None, None) => None,
                    (cloud, local) => Some(cloud.unwrap_or(0.0) + local.unwrap_or(0.0)),
                };
                match (total, row) {
                    (Some(total), Some((_, old, old_raw)))
                        if (old - total).abs() < 1e-6 && *old_raw == raw_id => {}
                    (Some(total), Some((id, _, _))) => {
                        self.conn.execute(
                            "UPDATE daily_metrics SET value = ?2, raw_record_id = ?3 WHERE id = ?1",
                            params![id, total, raw_id],
                        )?;
                        changed = true;
                    }
                    (Some(total), None) => {
                        self.insert_daily_metric_with_raw(
                            &DailyMetric {
                                date,
                                metric: metric.to_string(),
                                value: total,
                                unit: unit.to_string(),
                                source_scope: SourceScope::UserFused,
                                device_id: None,
                            },
                            raw_id,
                        )?;
                        changed = true;
                    }
                    (None, Some((id, _, _))) => {
                        self.conn
                            .execute("DELETE FROM daily_metrics WHERE id = ?1", [id])?;
                        changed = true;
                    }
                    (None, None) => {}
                }
            }
        }
        if changed {
            note_content_change();
        }
        Ok(())
    }

    /// 库里现有的合计行，按日期。
    fn stored_intake(
        &self,
        metric: &str,
        unit: &str,
        first: &str,
        last: &str,
    ) -> Result<BTreeMap<String, StoredIntake>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT id, date, value, raw_record_id FROM daily_metrics
             WHERE metric = ?1 AND unit = ?2 AND source_scope = ?3 AND device_id IS NULL
               AND import_batch_id IS NULL AND date >= ?4 AND date <= ?5",
        )?;
        let scope = SourceScope::UserFused;
        let rows = stmt.query_map(params![metric, unit, scope.as_str(), first, last], |row| {
            Ok((row.get(1)?, (row.get(0)?, row.get(2)?, row.get(3)?)))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// 有本机条目的日子，合计由哪两份组成：日期 → (云端, 本机)。
    fn stored_intake_parts(
        &self,
        metric: &str,
        first: &str,
        last: &str,
    ) -> Result<BTreeMap<String, (Option<f64>, f64)>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT date, cloud, local FROM food_day_parts
             WHERE metric = ?1 AND date >= ?2 AND date <= ?3",
        )?;
        let rows = stmt.query_map(params![metric, first, last], |row| {
            Ok((row.get(0)?, (row.get(1)?, row.get(2)?)))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    fn write_intake_part(
        &self,
        date: &str,
        metric: &str,
        unit: &str,
        old: Option<&(Option<f64>, f64)>,
        new: Option<(Option<f64>, f64)>,
    ) -> Result<bool> {
        if old == new.as_ref() {
            return Ok(false);
        }
        match new {
            Some((cloud, local)) => self.conn.execute(
                "INSERT INTO food_day_parts(date, metric, unit, cloud, local) VALUES(?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(date, metric) DO UPDATE SET
                    unit = excluded.unit, cloud = excluded.cloud, local = excluded.local",
                params![date, metric, unit, cloud, local],
            )?,
            None => self.conn.execute(
                "DELETE FROM food_day_parts WHERE date = ?1 AND metric = ?2",
                params![date, metric],
            )?,
        };
        Ok(true)
    }

    /// 保留期清理删掉旧的合计行之后，把本机条目那一份写回去：自己记的不受保留期管。
    pub(super) fn keep_local_intake_before(&self, cutoff: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE food_day_parts SET cloud = NULL WHERE date < ?1",
            [cutoff],
        )?;
        self.conn.execute(
            "INSERT INTO daily_metrics(date, metric, value, unit, source_scope, device_id, raw_record_id)
             SELECT date, metric, local, unit, ?2, NULL, NULL FROM food_day_parts WHERE date < ?1",
            params![cutoff, SourceScope::UserFused.as_str()],
        )?;
        Ok(())
    }

    /// 合并留存的 food 报文，再并入本机条目。`range` 限定只看窗口挨着这段日期的报文；`always` 那份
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
        let hidden = self.hidden_food_keys()?;
        let mut key_counts: HashMap<String, usize> = HashMap::new();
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
                for mut record in records {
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
                        let entry_key = cloud_entry_key(&record, &key, &mut key_counts);
                        let hidden = record.listed && hidden.contains(&entry_key);
                        record.entry.entry_key = record.listed.then_some(entry_key);
                        merged.live.push(LiveFood {
                            record,
                            bucket: key.clone(),
                            raw_id: Some(raw_id),
                            hidden,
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
        for entry in self.food_local_between(&first, &last)? {
            let record = entry.to_record();
            merged.live.push(LiveFood {
                hidden: record
                    .entry
                    .entry_key
                    .as_ref()
                    .is_some_and(|key| hidden.contains(key)),
                record,
                bucket: "local".into(),
                raw_id: None,
            });
        }
        Ok(merged)
    }

    fn hidden_food_keys(&self) -> Result<HashSet<String>> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT entry_key FROM food_hidden")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

//! 体重 / 体成分的本机录入和本机删除。
//!
//! - **手动录入**：没有 Zepp 兼容体重秤的人自己记一次称重。一次称重是一个导入批次（`source = 'manual'`），
//!   样本记着 `import_batch_id`，所以保留期清理不碰它、删掉就是撤销这一批；导入记录里不列出它。
//!   填了体重、本机又知道身高，就顺手按同一时刻记一条 BMI，和 Zepp 称重一样。
//! - **删掉同步来的错误称重**：样本从 `metric_samples` 搬进 `metric_sample_hidden`（迁移 v61），
//!   重放、重新同步都不会再写回来（`insert_metric_sample_with_raw`）；恢复就是原样搬回去。
//!
//! 都只改本机，不回写 Zepp 云端（开放平台没有写体重的接口，见 official-api-facts）。

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

use super::Database;
use crate::models::error::Result;

/// 手动录入样本的 `device_id`。
pub const MANUAL_DEVICE: &str = "manual";

/// 可以手动录入的指标，界面按这个顺序排。身高是资料不是测量，BMI 由体重和身高算。
pub const MANUAL_BODY_METRICS: [&str; 8] = [
    "weight",
    "body_fat_rate",
    "muscle_mass",
    "body_water_rate",
    "bone_mass",
    "protein_rate",
    "visceral_fat",
    "bmr",
];

/// 一次称重列表里展示的指标（多了 BMI）。
const WEIGH_IN_METRICS: [&str; 9] = [
    "weight",
    "bmi",
    "body_fat_rate",
    "muscle_mass",
    "body_water_rate",
    "bone_mass",
    "protein_rate",
    "visceral_fat",
    "bmr",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BodyReading {
    pub metric: String,
    pub value: f64,
    pub unit: String,
}

/// 一次称重：同一时刻的几项读数。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeighIn {
    pub timestamp: String,
    pub readings: Vec<BodyReading>,
    /// 手动录入的那一批；同步来的是 `None`。
    pub manual_batch_id: Option<i64>,
    /// 本机删掉了（可以恢复）。
    pub hidden: bool,
}

/// 这次录入为什么不收。界面按 [`Self::code`] 出文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BodyEntryRejected {
    Empty,
    Future,
    /// 不是可以手动录入的指标，或者同一项填了两次。
    Metric,
    /// 超出可信范围。
    Range,
    /// 同一分钟已经有一次称重。
    Taken,
}

impl BodyEntryRejected {
    pub fn code(self) -> &'static str {
        match self {
            Self::Empty => "err.body_entry.empty",
            Self::Future => "err.body_entry.future",
            Self::Metric => "err.body_entry.metric",
            Self::Range => "err.body_entry.range",
            Self::Taken => "err.body_entry.taken",
        }
    }
}

fn metric_list(metrics: &[&str]) -> String {
    metrics
        .iter()
        .map(|metric| format!("'{metric}'"))
        .collect::<Vec<_>>()
        .join(", ")
}

impl Database {
    /// 记一次称重，返回这一批的编号。`values` 是（指标, 数值），单位按 [`MANUAL_BODY_METRICS`] 的口径
    /// （体重、肌肉、骨量 kg，比例 %，内脏脂肪等级，基础代谢 kcal/day）。
    pub fn add_body_entry(
        &self,
        at: DateTime<Utc>,
        values: &[(String, f64)],
        now: DateTime<Utc>,
    ) -> Result<std::result::Result<i64, BodyEntryRejected>> {
        if values.is_empty() {
            return Ok(Err(BodyEntryRejected::Empty));
        }
        if at > now + chrono::Duration::minutes(5) {
            return Ok(Err(BodyEntryRejected::Future));
        }
        let mut readings: Vec<(&'static str, f64, &'static str)> = Vec::new();
        for (metric, value) in values {
            let Some(name) = MANUAL_BODY_METRICS.iter().find(|m| **m == metric) else {
                return Ok(Err(BodyEntryRejected::Metric));
            };
            let (unit, (low, high)) =
                crate::normalizer::body_metric_spec(name).expect("manual metrics are body metrics");
            if !value.is_finite() || *value < low || *value > high {
                return Ok(Err(BodyEntryRejected::Range));
            }
            if readings.iter().any(|(seen, _, _)| seen == name) {
                return Ok(Err(BodyEntryRejected::Metric));
            }
            readings.push((name, *value, unit));
        }
        if let Some((_, weight, _)) = readings.iter().find(|(m, _, _)| *m == "weight") {
            let height: Option<f64> = self
                .conn
                .query_row(
                    "SELECT value FROM metric_samples WHERE metric = 'height'
                     ORDER BY timestamp DESC LIMIT 1",
                    [],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(height) = height.filter(|h| *h >= 50.0) {
                let bmi = weight / (height / 100.0).powi(2);
                if let Some((unit, (low, high))) = crate::normalizer::body_metric_spec("bmi") {
                    if (low..=high).contains(&bmi) {
                        readings.push(("bmi", (bmi * 10.0).round() / 10.0, unit));
                    }
                }
            }
        }
        // 同一分钟已经有这项读数（同步来的或之前录的）就不收：时间点上会叠成两条。
        let timestamp = at.to_rfc3339();
        for (metric, _, _) in &readings {
            let taken: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM metric_samples WHERE metric = ?1
                    AND CAST(strftime('%s', timestamp) AS INTEGER) / 60 = ?2 / 60)",
                params![metric, at.timestamp()],
                |row| row.get(0),
            )?;
            if taken {
                return Ok(Err(BodyEntryRejected::Taken));
            }
        }

        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let written = (|| -> Result<i64> {
            self.conn.execute(
                "INSERT INTO import_batches(source, file_name, imported_at, added, duplicates, unreadable, health_added)
                 VALUES('manual', NULL, ?1, 0, 0, 0, ?2)",
                params![now.to_rfc3339(), readings.len() as i64],
            )?;
            let batch_id = self.conn.last_insert_rowid();
            for (metric, value, unit) in &readings {
                self.conn.execute(
                    "INSERT INTO metric_samples
                        (metric, timestamp, value, unit, source_scope, device_id, raw_record_id, import_batch_id)
                     VALUES (?1, ?2, ?3, ?4, 'device', ?5, NULL, ?6)",
                    params![metric, timestamp, value, unit, MANUAL_DEVICE, batch_id],
                )?;
            }
            Ok(batch_id)
        })();
        match written {
            Ok(batch_id) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(Ok(batch_id))
            }
            Err(error) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(error)
            }
        }
    }

    /// 删掉一次手动录入（撤销那一批）。不是手动录入的批次不动，返回 `false`。
    pub fn delete_body_entry(&self, batch_id: i64, now: DateTime<Utc>) -> Result<bool> {
        let manual: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM import_batches
                WHERE id = ?1 AND source = 'manual' AND undone_at IS NULL)",
            [batch_id],
            |row| row.get(0),
        )?;
        if !manual {
            return Ok(false);
        }
        self.undo_import_batch(batch_id, now)?;
        Ok(true)
    }

    /// 最近的称重，新的在前，最多 `limit` 次；本机删掉的也列出来（`hidden`），可以恢复。
    pub fn weigh_ins(&self, limit: usize) -> Result<Vec<WeighIn>> {
        let metrics = metric_list(&WEIGH_IN_METRICS);
        let sql = format!(
            "SELECT timestamp, metric, value, unit, import_batch_id, 0 FROM metric_samples
              WHERE metric IN ({metrics})
               AND timestamp IN (SELECT DISTINCT timestamp FROM metric_samples
                                  WHERE metric = 'weight'
                                     OR import_batch_id IN (SELECT id FROM import_batches
                                                             WHERE source = 'manual' AND undone_at IS NULL)
                                  ORDER BY timestamp DESC LIMIT ?1)
             UNION ALL
             SELECT timestamp, metric, value, unit, NULL, 1 FROM metric_sample_hidden
              WHERE metric IN ({metrics})
             ORDER BY 1 DESC"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map([limit as i64], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, f64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, bool>(5)?,
            ))
        })?;
        let mut out: Vec<WeighIn> = Vec::new();
        for row in rows {
            let (timestamp, metric, value, unit, batch, hidden) = row?;
            let reading = BodyReading {
                metric,
                value,
                unit,
            };
            match out
                .iter_mut()
                .find(|w| w.timestamp == timestamp && w.hidden == hidden)
            {
                Some(entry) => {
                    entry.readings.push(reading);
                    entry.manual_batch_id = entry.manual_batch_id.or(batch);
                }
                None => out.push(WeighIn {
                    timestamp,
                    readings: vec![reading],
                    manual_batch_id: batch,
                    hidden,
                }),
            }
        }
        for entry in &mut out {
            entry.readings.sort_by_key(|reading| {
                WEIGH_IN_METRICS
                    .iter()
                    .position(|m| *m == reading.metric)
                    .unwrap_or(usize::MAX)
            });
        }
        // 手动录入的哪怕只记了体脂也要列出来：不列就删不掉，同一分钟再录还会被 Taken 挡住。
        out.retain(|entry| {
            entry.manual_batch_id.is_some() || entry.readings.iter().any(|r| r.metric == "weight")
        });
        out.truncate(limit);
        Ok(out)
    }

    /// 本机删掉同步来的一次称重（同一时刻的体重和体成分一起）。返回搬走了几条读数。
    /// 手动录入的不走这里（用 [`Self::delete_body_entry`]）。
    pub fn hide_weigh_in(&self, timestamp: &str, now: DateTime<Utc>) -> Result<usize> {
        let metrics = metric_list(&WEIGH_IN_METRICS);
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let moved = (|| -> Result<usize> {
            let moved = self.conn.execute(
                &format!(
                    "INSERT OR REPLACE INTO metric_sample_hidden
                        (metric, timestamp, value, unit, source_scope, device_id, raw_record_id, hidden_at)
                     SELECT metric, timestamp, value, unit, source_scope, device_id, raw_record_id, ?2
                       FROM metric_samples
                      WHERE timestamp = ?1 AND metric IN ({metrics}) AND import_batch_id IS NULL"
                ),
                params![timestamp, now.to_rfc3339()],
            )?;
            self.conn.execute(
                &format!(
                    "DELETE FROM metric_samples
                      WHERE timestamp = ?1 AND metric IN ({metrics}) AND import_batch_id IS NULL"
                ),
                [timestamp],
            )?;
            Ok(moved)
        })();
        match moved {
            Ok(moved) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(moved)
            }
            Err(error) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(error)
            }
        }
    }

    /// 恢复本机删掉的一次称重，原样搬回去。返回搬回几条。
    pub fn restore_weigh_in(&self, timestamp: &str) -> Result<usize> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let moved = (|| -> Result<usize> {
            // 删掉以后原始报文可能被整理过：对不上的报文编号就不挂了（外键）。
            let moved = self.conn.execute(
                "INSERT OR IGNORE INTO metric_samples
                    (metric, timestamp, value, unit, source_scope, device_id, raw_record_id)
                 SELECT h.metric, h.timestamp, h.value, h.unit, h.source_scope, h.device_id,
                        (SELECT r.id FROM raw_records r WHERE r.id = h.raw_record_id)
                   FROM metric_sample_hidden h
                  WHERE h.timestamp = ?1",
                [timestamp],
            )?;
            self.conn.execute(
                "DELETE FROM metric_sample_hidden WHERE timestamp = ?1",
                [timestamp],
            )?;
            Ok(moved)
        })();
        match moved {
            Ok(moved) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(moved)
            }
            Err(error) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{MetricSample, SourceScope};

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    fn synced(db: &Database, metric: &str, when: &str, value: f64, unit: &str) {
        db.insert_metric_sample(&MetricSample {
            metric: metric.into(),
            timestamp: at(when),
            value,
            unit: unit.into(),
            source_scope: SourceScope::Device,
            device_id: None,
        })
        .unwrap();
    }

    #[test]
    fn a_manual_weigh_in_adds_bmi_and_is_deleted_as_one_batch() {
        let db = Database::in_memory().unwrap();
        synced(&db, "height", "2026-01-01T08:00:00Z", 180.0, "cm");
        let now = at("2026-03-02T09:00:00Z");
        let batch = db
            .add_body_entry(
                at("2026-03-02T07:30:00Z"),
                &[("weight".into(), 81.0), ("body_fat_rate".into(), 18.5)],
                now,
            )
            .unwrap()
            .unwrap();
        let list = db.weigh_ins(10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].manual_batch_id, Some(batch));
        let metrics: Vec<_> = list[0].readings.iter().map(|r| r.metric.as_str()).collect();
        assert_eq!(metrics, ["weight", "bmi", "body_fat_rate"]);
        assert_eq!(list[0].readings[1].value, 25.0);
        // 导入记录里看不到手动录入。
        assert!(db.import_batches().unwrap().is_empty());

        assert!(db.delete_body_entry(batch, now).unwrap());
        assert!(db.weigh_ins(10).unwrap().is_empty());
        assert!(!db.delete_body_entry(batch, now).unwrap());
    }

    #[test]
    fn a_manual_entry_without_weight_is_listed_and_can_be_deleted() {
        let db = Database::in_memory().unwrap();
        let now = at("2026-03-02T09:00:00Z");
        let batch = db
            .add_body_entry(
                at("2026-03-02T07:30:00Z"),
                &[("body_fat_rate".into(), 18.0)],
                now,
            )
            .unwrap()
            .unwrap();
        let list = db.weigh_ins(10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].manual_batch_id, Some(batch));
        assert_eq!(list[0].readings[0].metric, "body_fat_rate");

        assert!(db.delete_body_entry(batch, now).unwrap());
        assert!(db.weigh_ins(10).unwrap().is_empty());
    }

    #[test]
    fn manual_entries_are_checked_against_the_body_ranges() {
        let db = Database::in_memory().unwrap();
        let now = at("2026-03-02T09:00:00Z");
        let when = at("2026-03-02T07:30:00Z");
        let rejected = |at: DateTime<Utc>, values: &[(String, f64)]| {
            db.add_body_entry(at, values, now).unwrap().err()
        };
        assert_eq!(rejected(when, &[]), Some(BodyEntryRejected::Empty));
        assert_eq!(
            rejected(when, &[("weight".into(), 900.0)]),
            Some(BodyEntryRejected::Range)
        );
        assert_eq!(
            rejected(when, &[("height".into(), 180.0)]),
            Some(BodyEntryRejected::Metric)
        );
        assert_eq!(
            rejected(when, &[("weight".into(), 70.0), ("weight".into(), 71.0)]),
            Some(BodyEntryRejected::Metric)
        );
        assert_eq!(
            rejected(at("2026-03-03T07:30:00Z"), &[("weight".into(), 70.0)]),
            Some(BodyEntryRejected::Future)
        );
        assert_eq!(rejected(when, &[("weight".into(), 70.0)]), None);
        // 同一分钟再记一次：叠成两条，不收。
        assert_eq!(
            rejected(
                when + chrono::Duration::seconds(20),
                &[("weight".into(), 70.5)]
            ),
            Some(BodyEntryRejected::Taken)
        );
    }

    #[test]
    fn a_hidden_synced_weigh_in_stays_out_through_replay_and_comes_back_on_restore() {
        let db = Database::in_memory().unwrap();
        let when = "2026-03-01T07:00:00+00:00";
        synced(&db, "weight", when, 140.0, "kg");
        synced(&db, "bmi", when, 43.2, "kg/m2");
        synced(&db, "weight", "2026-03-02T07:00:00+00:00", 70.0, "kg");
        let now = at("2026-03-02T09:00:00Z");

        assert_eq!(db.hide_weigh_in(when, now).unwrap(), 2);
        let list = db.weigh_ins(10).unwrap();
        assert_eq!(
            list.iter()
                .map(|w| (w.timestamp.as_str(), w.hidden))
                .collect::<Vec<_>>(),
            [("2026-03-02T07:00:00+00:00", false), (when, true)]
        );
        // 重放 / 重新同步写同一条：不再回来。
        synced(&db, "weight", when, 140.0, "kg");
        assert_eq!(
            db.weigh_ins(10)
                .unwrap()
                .iter()
                .filter(|w| !w.hidden)
                .count(),
            1
        );

        assert_eq!(db.restore_weigh_in(when).unwrap(), 2);
        let list = db.weigh_ins(10).unwrap();
        assert!(list.iter().all(|w| !w.hidden));
        assert_eq!(list.len(), 2);
    }
}

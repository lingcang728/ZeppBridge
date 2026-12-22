//! 训记的组补进时间重叠的手表运动（导入时用户勾了才做）。
//!
//! 手表记下了心率、时长和汇总，训记记下了每组的动作、重量和次数。两边都要，所以不另建一条运动，
//! 而是把训记的组盖在手表那条运动上：
//!
//! * 补进去的组存一份在 `workout_strength_overlays`；每次这条运动的序列被重写（同步、重放、
//!   FIT 修正）都会走 [`Database::replace_workout_series`]，写完云端的组后在这里再盖一次，
//!   所以重新同步不会把它冲掉；
//! * 盖之前那一刻的组也记一份（`original_json`）。撤销那一批时先按云端明细重解一遍，
//!   本机没有明细报文时才放回记下的那份。
//!
//! 云端原始报文和手表的汇总一个字都不动，也不回写云端。

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};

use super::Database;
use crate::models::error::Result;
use crate::models::StrengthSetRow;

impl Database {
    /// 这条运动有补进来的组就盖上，手工录入的再盖在最上面。`replace_workout_series` 写完云端的组后调。
    pub(super) fn reapply_strength_overlay(&self, workout_id: &str) -> Result<()> {
        let sets: Option<String> = self
            .conn
            .query_row(
                "SELECT sets_json FROM workout_strength_overlays WHERE workout_id = ?1",
                [workout_id],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(sets) = sets {
            let sets: Vec<StrengthSetRow> = serde_json::from_str(&sets)?;
            self.conn.execute(
                "DELETE FROM workout_strength_sets WHERE workout_id = ?1",
                [workout_id],
            )?;
            self.insert_strength_sets(workout_id, &sets)?;
        }
        self.reapply_strength_log(workout_id)
    }

    /// 把这批的组补进 `workout_id`。同一条运动之前补过（上一批训记），换成这一批的，
    /// 但「补之前的组」仍是最早那份。调用方在事务里。
    pub(super) fn put_strength_overlay(
        &self,
        workout_id: &str,
        batch_id: i64,
        source: &str,
        sets: &[StrengthSetRow],
        now: DateTime<Utc>,
    ) -> Result<()> {
        let original = match self
            .conn
            .query_row(
                "SELECT original_json FROM workout_strength_overlays WHERE workout_id = ?1",
                [workout_id],
                |row| row.get::<_, String>(0),
            )
            .optional()?
        {
            Some(original) => original,
            None => serde_json::to_string(&match self.sets_under_strength_log(workout_id)? {
                Some(sets) => sets,
                None => self
                    .load_workout_strength(workout_id)?
                    .map(|detail| detail.sets)
                    .unwrap_or_default(),
            })?,
        };
        self.conn.execute(
            "INSERT INTO workout_strength_overlays(workout_id, batch_id, source, sets_json, original_json, created_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(workout_id) DO UPDATE SET
                batch_id = excluded.batch_id,
                source = excluded.source,
                sets_json = excluded.sets_json,
                created_at = excluded.created_at",
            params![
                workout_id,
                batch_id,
                source,
                serde_json::to_string(sets)?,
                original,
                now.to_rfc3339()
            ],
        )?;
        self.reapply_strength_overlay(workout_id)
    }

    /// 撤销这一批补进去的组，返回放回了几条运动。调用方在事务里。
    pub(super) fn drop_strength_overlays_for_batch(&self, batch_id: i64) -> Result<usize> {
        let rows: Vec<(String, String)> = {
            let mut stmt = self.conn.prepare(
                "SELECT workout_id, original_json FROM workout_strength_overlays WHERE batch_id = ?1",
            )?;
            let rows = stmt.query_map([batch_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        for (workout_id, original) in &rows {
            self.conn.execute(
                "DELETE FROM workout_strength_overlays WHERE workout_id = ?1",
                [workout_id],
            )?;
            match self.decode_cloud_detail(workout_id)? {
                Some(cloud) => self.apply_cloud_series(workout_id, &cloud)?,
                None => {
                    let sets: Vec<StrengthSetRow> = serde_json::from_str(original)?;
                    self.conn.execute(
                        "DELETE FROM workout_strength_sets WHERE workout_id = ?1",
                        [workout_id],
                    )?;
                    self.insert_strength_sets(workout_id, &sets)?;
                    self.reapply_strength_log(workout_id)?;
                }
            }
        }
        Ok(rows.len())
    }
}

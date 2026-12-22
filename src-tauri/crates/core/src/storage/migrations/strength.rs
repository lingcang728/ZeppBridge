//! v69：本机力量训练记录与模板。

use super::*;

impl Database {
    /// `strength_logs`：手工录入的训练，一行一次。这次训练在哪条运动上显示由 `attached_to` 决定：
    /// 空 = 自己另建的那条（`strength-log-<id>`），否则是同一时间的手表或导入记录，
    /// `original_json` 是那条记录原来的组，拆开时放回。规则见 `storage/strength_log.rs`。
    ///
    /// `strength_templates`：用户存的训练模板。两张表都是用户自己写的，重放、重新同步、保留期清理都不碰。
    pub(super) fn migrate_v69_strength(&self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS strength_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                sets_json TEXT NOT NULL,
                attached_to TEXT UNIQUE,
                original_json TEXT,
                batch_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_strength_logs_start ON strength_logs(start_time);
             CREATE TABLE IF NOT EXISTS strength_templates (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                items_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );",
        )?;
        Ok(())
    }
}

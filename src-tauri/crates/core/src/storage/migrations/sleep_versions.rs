//! v71：睡眠旧版，以及每段睡眠自己的静息心率。

use super::*;

impl Database {
    pub(super) fn migrate_v71_sleep_versions(&self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sleep_versions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                channel TEXT NOT NULL,
                device_id TEXT NOT NULL DEFAULT '',
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                fetched_at TEXT NOT NULL,
                content TEXT NOT NULL,
                chosen INTEGER NOT NULL DEFAULT 0,
                UNIQUE (channel, device_id, start_time, end_time)
             );",
        )?;
        // 旧通道的静息心率写在睡眠槽位里。跟着那一段睡眠存，当天取哪一段就用哪一段的。
        // 已有的行靠重放原始报文补上。
        self.ensure_table_columns("sleep_sessions", &[("resting_hr", "REAL")])
    }
}

//! v68：咖啡因、饮水、心情与一句话、状态、经期。

use super::*;

impl Database {
    /// - `drinks`：一次喝的一杯（咖啡、茶、水……）。`date` 是喝的那天的本地日期，`caffeine_mg` 为 0 就是不含。
    /// - `day_notes`：一天一行，心情 1–5 和一句话。
    /// - `state_modes`：「生病」「休养」的起止，没结束的 `end_date` 是 NULL。
    /// - `deviation_feedback`：状态偏离提醒准不准，一晚一条。
    /// - `cycle_days`：经期的每一天，记了就有一行。
    pub(super) fn migrate_v68_daily(&self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS drinks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT NOT NULL,
                drunk_at TEXT NOT NULL,
                kind TEXT NOT NULL,
                name TEXT,
                volume_ml REAL,
                caffeine_mg REAL NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_drinks_date ON drinks(date);
            CREATE TABLE IF NOT EXISTS day_notes (
                date TEXT PRIMARY KEY,
                mood INTEGER,
                note TEXT,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS state_modes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mode TEXT NOT NULL,
                start_date TEXT NOT NULL,
                end_date TEXT
            );
            CREATE TABLE IF NOT EXISTS deviation_feedback (
                date TEXT PRIMARY KEY,
                verdict TEXT NOT NULL,
                level TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cycle_days (
                date TEXT PRIMARY KEY,
                created_at TEXT NOT NULL
            );",
        )?;
        Ok(())
    }
}

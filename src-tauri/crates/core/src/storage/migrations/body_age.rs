//! v70：年龄魔方的设置和血检。

use super::*;

impl Database {
    pub(super) fn migrate_v70_body_age(&self) -> Result<()> {
        // 设置只有一行。出生只存到月：够算年龄。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS body_age_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                birth_month TEXT,
                sex TEXT,
                window_days INTEGER NOT NULL DEFAULT 180,
                excluded TEXT NOT NULL DEFAULT '[]',
                strength_confirmed INTEGER,
                recalculated_on TEXT,
                updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS body_age_labs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                drawn_on TEXT NOT NULL UNIQUE,
                albumin_g_l REAL NOT NULL,
                creatinine_umol_l REAL NOT NULL,
                glucose_mmol_l REAL NOT NULL,
                crp_mg_l REAL NOT NULL,
                lymphocyte_pct REAL NOT NULL,
                mcv_fl REAL NOT NULL,
                rdw_pct REAL NOT NULL,
                alp_u_l REAL NOT NULL,
                wbc_10e9_l REAL NOT NULL,
                updated_at TEXT NOT NULL
             );",
        )?;
        Ok(())
    }
}

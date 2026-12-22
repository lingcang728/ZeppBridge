//! v67：本机饮食条目。
//!
//! - `food_local_entries`：自己记的一餐里的一样食物。每次保存是一个导入批次（`import_batches`，
//!   `source = 'manual'`），整批可撤销；和 Zepp 的饮食报文分开存，在 `merge_food()` 里合并。
//! - `food_photos`：一批最多一张图，两份文件（缩略图、给 AI 读的）在数据目录的 `food-photos/`，
//!   表里只记编号和尺寸。
//! - `food_hidden`：用户隐藏的条目（多半是和本机条目重复的 Zepp 那条），不进列表也不进合计。
//! - `food_day_parts`：有本机条目的日子，日合计里云端、本机各占多少。云端的报文可能早就过了
//!   保留期，撤销本机条目时靠它把云端那部分原样还回去。
//! - `food_favorites`：常用。`food_products`：条码查过的商品（公开资料，不是用户数据）。

use super::*;

impl Database {
    pub(super) fn migrate_v67_food(&self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS food_local_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                import_batch_id INTEGER NOT NULL REFERENCES import_batches(id),
                date TEXT NOT NULL,
                eaten_at TEXT NOT NULL,
                meal_type TEXT NOT NULL,
                name TEXT NOT NULL,
                spec TEXT,
                category TEXT,
                portion_amount REAL,
                portion_unit TEXT,
                servings REAL NOT NULL,
                eaten_percent REAL NOT NULL,
                nutrients_json TEXT NOT NULL,
                items_json TEXT NOT NULL DEFAULT '[]',
                confidence TEXT,
                barcode TEXT,
                origin TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_food_local_entries_date ON food_local_entries(date);
             CREATE INDEX IF NOT EXISTS idx_food_local_entries_batch ON food_local_entries(import_batch_id);
             CREATE TABLE IF NOT EXISTS food_photos (
                id TEXT PRIMARY KEY,
                import_batch_id INTEGER NOT NULL UNIQUE REFERENCES import_batches(id),
                format TEXT NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                bytes INTEGER NOT NULL,
                created_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS food_hidden (
                entry_key TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                hidden_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS food_day_parts (
                date TEXT NOT NULL,
                metric TEXT NOT NULL,
                unit TEXT NOT NULL,
                cloud REAL,
                local REAL NOT NULL,
                PRIMARY KEY (date, metric)
             );
             CREATE TABLE IF NOT EXISTS food_favorites (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                spec TEXT,
                category TEXT,
                portion_amount REAL,
                portion_unit TEXT,
                nutrients_json TEXT NOT NULL,
                items_json TEXT NOT NULL DEFAULT '[]',
                barcode TEXT,
                created_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS food_products (
                barcode TEXT PRIMARY KEY,
                product_json TEXT NOT NULL,
                fetched_at TEXT NOT NULL
             );",
        )?;
        Ok(())
    }
}

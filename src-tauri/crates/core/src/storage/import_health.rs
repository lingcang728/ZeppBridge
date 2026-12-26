//! 撤销旧批次里的健康样本。
//!
//! 早先的版本能从别的应用的备份里补心率、步数、睡眠这些健康数据，每行记着 `import_batch_id`
//! （迁移 v51）。现在不再有这样的来源，但已经补进来的数据照常显示，整批撤销时也要一起删掉。
//! 保留期清理和「最新数据」都跳过带 `import_batch_id` 的行。

use super::Database;
use crate::models::error::Result;

impl Database {
    /// 撤销一批时删掉它的健康数据，在调用方的事务里。
    pub(super) fn delete_imported_health(&self, batch_id: i64) -> Result<()> {
        for table in ["sleep_stages", "sleep_nap_stages"] {
            self.conn.execute(
                &format!(
                    "DELETE FROM {table} WHERE sleep_id IN
                        (SELECT sleep_id FROM sleep_sessions WHERE import_batch_id = ?1)"
                ),
                [batch_id],
            )?;
        }
        for table in ["sleep_sessions", "metric_samples", "daily_metrics"] {
            self.conn.execute(
                &format!("DELETE FROM {table} WHERE import_batch_id = ?1"),
                [batch_id],
            )?;
        }
        Ok(())
    }
}

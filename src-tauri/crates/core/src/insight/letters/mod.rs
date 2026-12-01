//! 信匣里由应用自己写的信。现在只有第一封来信（`first.rs`）：第一次同步完成后寄，一库一封。
//!
//! 只陈述事实，不生成自然语言，也不和任何人群比较——和本地周报同一条规矩。信是写下那一刻的快照，
//! 存进 `data_letters`：以后补拉、重解析改了派生数据，旧信也不变。用户排除的指标
//! （[`crate::storage::metric_prefs`]）在读出时去掉，不在写入时去掉：恢复参与分析后那一项会回来。
//!
//! 同一张表里还有以前的每周来信和时间胶囊：界面不再读它们，行留在库里，整行跟着
//! 「带走我的一切」导出（`storage::my_records`）。

use super::*;
use rusqlite::{params, OptionalExtension};

mod first;
pub use first::{FirstLetter, FIRST_LETTER_PERIOD_KEY};

/// 信匣里的一封数据来信。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DataLetter {
    pub id: i64,
    pub kind: String,
    pub written_at: String,
    pub first: Option<FirstLetter>,
}

/// 来信提醒要看的：第一封来信。「看没看过」不在这里判断，界面自己记。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MailStatus {
    pub first_letter_id: Option<i64>,
}

impl Database {
    /// 来信提醒用的状态。不读正文。
    pub fn data_letter_mail_status(&self) -> Result<MailStatus> {
        let first_letter_id = self
            .conn
            .query_row(
                "SELECT id FROM data_letters WHERE kind = 'first' LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(MailStatus { first_letter_id })
    }

    /// 信匣要显示的数据来信；去掉用户排除的指标。
    pub fn data_letters(&self) -> Result<Vec<DataLetter>> {
        let excluded = self.excluded_metrics()?;
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, written_at, body FROM data_letters
             WHERE kind = 'first' ORDER BY written_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;
        let mut letters = Vec::new();
        for row in rows {
            let (id, kind, written_at, body) = row?;
            let Ok(mut first) = serde_json::from_str::<FirstLetter>(&body) else {
                continue;
            };
            first.strip(|metric| !excluded.iter().any(|item| item == metric));
            letters.push(DataLetter {
                id,
                kind,
                written_at,
                first: Some(first),
            });
        }
        Ok(letters)
    }
}

#[cfg(test)]
mod first_tests;

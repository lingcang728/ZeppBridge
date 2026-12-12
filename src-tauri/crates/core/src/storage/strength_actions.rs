//! 力量动作的本地名、归并和肌群修正（`strength_action_local`，v58）。
//!
//! 用户自己的东西：以 Zepp 动作编号或训记本地编号为键，只影响力量进步怎么汇总、怎么叫，
//! 逐组记录里的编号从不改写——删掉这一行就回到原样。

use super::*;
use crate::decoder::strength::STRENGTH_MUSCLE_GROUPS;
use crate::strength_progress::UNASSIGNED_ACTION;

/// 本地名最长多少个字。
pub const MAX_ALIAS_CHARS: usize = 60;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthActionLocal {
    pub action_code: i32,
    /// 本地名；空 = 用 Zepp 的名字。
    #[serde(default)]
    pub alias: Option<String>,
    /// 算进步时并到哪个动作；空 = 自己算。
    #[serde(default)]
    pub merge_into: Option<i32>,
    /// 改过的主肌群；空 = 用 Zepp 的。
    #[serde(default)]
    pub muscle_group: Option<String>,
}

fn invalid(message: &str) -> ZeppBridgeError {
    ZeppBridgeError::ConfigError(message.into())
}

impl Database {
    pub fn strength_action_locals(&self) -> Result<Vec<StrengthActionLocal>> {
        let mut statement = self.conn.prepare(
            "SELECT action_code, alias, merge_into, muscle_group
               FROM strength_action_local ORDER BY action_code",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(StrengthActionLocal {
                action_code: row.get(0)?,
                alias: row.get(1)?,
                merge_into: row.get(2)?,
                muscle_group: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// 存一个动作的本地修正。三项都空就删掉那一行。校验不过报错，不替用户改成别的值。
    pub fn save_strength_action_local(&self, input: &StrengthActionLocal) -> Result<()> {
        let code = input.action_code;
        if matches!(code, UNASSIGNED_ACTION | -1) {
            return Err(invalid("「未选动作」不能起名或归并"));
        }
        let alias = match input.alias.as_deref().map(str::trim) {
            None | Some("") => None,
            Some(name) if name.chars().count() > MAX_ALIAS_CHARS => {
                return Err(invalid("动作名太长"));
            }
            Some(name) => Some(name.to_string()),
        };
        if let Some(group) = input.muscle_group.as_deref() {
            if !STRENGTH_MUSCLE_GROUPS.contains(&group) {
                return Err(invalid("不认识的肌群"));
            }
        }
        if let Some(target) = input.merge_into {
            self.check_merge(code, target)?;
        }
        if alias.is_none() && input.merge_into.is_none() && input.muscle_group.is_none() {
            self.conn.execute(
                "DELETE FROM strength_action_local WHERE action_code = ?1",
                [code],
            )?;
            return Ok(());
        }
        self.conn.execute(
            "INSERT INTO strength_action_local(action_code, alias, merge_into, muscle_group, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(action_code) DO UPDATE SET alias = excluded.alias,
                merge_into = excluded.merge_into, muscle_group = excluded.muscle_group,
                updated_at = excluded.updated_at",
            params![
                code,
                alias,
                input.merge_into,
                input.muscle_group,
                Utc::now().to_rfc3339()
            ],
        )?;
        Ok(())
    }

    /// 归并只走一层：目标不能是自己、不能已经并到别处，自己也不能已经被别的动作并进来。
    fn check_merge(&self, code: i32, target: i32) -> Result<()> {
        if matches!(target, UNASSIGNED_ACTION | -1) || target == code {
            return Err(invalid("不能归并到这个动作"));
        }
        let chained: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM strength_action_local
                            WHERE (action_code = ?1 AND merge_into IS NOT NULL) OR merge_into = ?2)",
            params![target, code],
            |row| row.get(0),
        )?;
        if chained {
            return Err(invalid("归并不能成链"));
        }
        Ok(())
    }
}

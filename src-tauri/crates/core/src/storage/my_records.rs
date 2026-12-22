//! 「带走我的一切」：用户自己在 ZeppBridge 里写下、判断、整理的东西，
//! 一份 JSON 全部带走——打分、批注、跑鞋、比赛、伤病、纪元、教练档案、AI 任务与提示词历史、
//! 交给 AI 的记录、训练计划草稿与发布账本、信匣里的信、手动指认、裁剪与隐藏、导入批次、自己记的饮食（饮食配图只有编号和尺寸，图片本体不进 JSON）。
//!
//! 健康数据本身不在这里：那些在云端有、在「导出」里另有 JSON / CSV / FIT / GPX。这一份是
//! 「理解」的那一半，用户知道随时能带走，才敢往里存。
//!
//! 逐表原样导出（列名就是键），不做转换，以后表加了列也自动带上。时间胶囊也一样，没到开封日的
//! 照样带原文：应用里已经没有封和拆胶囊的地方，这里是取回它们的唯一出口。
use chrono::{DateTime, Utc};
use rusqlite::types::ValueRef;
use serde_json::{json, Map, Value};

use super::Database;
use crate::models::error::Result;

/// 导出哪些表。只放用户自己产生的东西；同步来的健康数据、报文和内部账本不在这里。
pub const MY_RECORD_TABLES: [&str; 40] = [
    "workout_feedback",
    "sleep_journal",
    "drinks",
    "day_notes",
    "state_modes",
    "deviation_feedback",
    "cycle_days",
    "workout_annotations",
    "workout_local_state",
    "workout_code_labels",
    "device_model_overrides",
    "device_local_state",
    "strength_action_local",
    "workout_trims",
    "sleep_hidden",
    "sleep_versions",
    "shoes",
    "races",
    "injuries",
    "life_events",
    "coach_notes",
    "ai_tasks",
    "ai_task_templates",
    "ai_prompt_versions",
    "ai_exchanges",
    "training_plan_drafts",
    "training_plan_workouts",
    "training_plan_publishes",
    "data_letters",
    "import_batches",
    "workout_imports",
    "workout_fit_overrides",
    "food_local_entries",
    "food_favorites",
    "food_hidden",
    "food_photos",
    "strength_logs",
    "strength_templates",
    "body_age_settings",
    "body_age_labs",
];

pub const MY_RECORDS_FORMAT: &str = "zeppbridge-my-records";

impl Database {
    pub fn export_my_records(&self, now: DateTime<Utc>) -> Result<Value> {
        let mut tables = Map::new();
        let mut counts = Map::new();
        for table in MY_RECORD_TABLES {
            let exists: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
                [table],
                |row| row.get(0),
            )?;
            if !exists {
                continue;
            }
            let rows = self.table_rows(table)?;
            counts.insert(table.to_string(), json!(rows.len()));
            tables.insert(table.to_string(), Value::Array(rows));
        }
        Ok(json!({
            "format": MY_RECORDS_FORMAT,
            "version": 1,
            "exported_at": now.to_rfc3339(),
            "counts": counts,
            "tables": tables,
        }))
    }

    fn table_rows(&self, table: &str) -> Result<Vec<Value>> {
        // 表名只来自上面的常量，不是外部输入。
        let mut stmt = self.conn.prepare(&format!("SELECT * FROM {table}"))?;
        let names: Vec<String> = stmt.column_names().iter().map(|n| n.to_string()).collect();
        let mut rows = stmt.query([])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let mut object = Map::new();
            for (index, name) in names.iter().enumerate() {
                // 原始采样和轨迹只用于撤销 FIT 修正，属于健康数据。
                if table == "workout_fit_overrides" && name == "original_series_json" {
                    continue;
                }
                let value = match row.get_ref(index)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(v) => json!(v),
                    ValueRef::Real(v) => json!(v),
                    ValueRef::Text(bytes) => {
                        Value::String(String::from_utf8_lossy(bytes).into_owned())
                    }
                    ValueRef::Blob(bytes) => Value::String(hex::encode(bytes)),
                };
                object.insert(name.clone(), value);
            }
            out.push(Value::Object(object));
        }
        Ok(out)
    }
}

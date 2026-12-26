//! 自己在 ZeppBridge 里记的饮食（v67）。
//!
//! 一次保存是一个导入批次（`import_batches`，`source = 'manual'`），可以是一样食物，也可以是 AI 从一张
//! 外卖截图里读出来的几样，撤销就是整批删掉。只在本机，不回写 Zepp。
//!
//! 数按**一份**存（菜单、包装、AI 给的都是一份的数），吃了几份、实际吃下几成另存；日合计用
//! `一份 × 份数 × 比例`。每个数各自带来源，界面和导出都照来源标注。没有的营养素就是没有这一项，
//! 从不写 0。
//!
//! 合进列表和日合计在 [`super::food`]。

use super::food_photos::StoredPhoto;
use super::Database;
use crate::models::error::Result;
use crate::models::{FoodEntry, ZeppBridgeError};
use crate::normalizer::FoodRecord;
use chrono::{DateTime, FixedOffset, Local, NaiveDate, Utc};
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 能记的营养素：键（和 Zepp 条目同名）、单位、一份的合理上限。
pub const FOOD_NUTRIENTS: [(&str, &str, f64); 5] = [
    ("intake_calories", "kcal", 10_000.0),
    ("intake_protein_g", "g", 2_000.0),
    ("intake_fat_g", "g", 2_000.0),
    ("intake_carbs_g", "g", 2_000.0),
    ("fiber_g", "g", 1_000.0),
];

pub const MEAL_TYPES: [&str; 4] = ["breakfast", "lunch", "dinner", "snack"];

/// 食物大类：没有照片时按它配图。
pub const FOOD_CATEGORIES: [&str; 19] = [
    "breakfast",
    "burger",
    "dessert",
    "dumplings",
    "fruit",
    "noodles",
    "pizza",
    "protein",
    "rice-bowl",
    "rice",
    "egg",
    "bread",
    "milk",
    "drink",
    "stir-fry",
    "hotpot",
    "salad",
    "snack",
    "soup",
];

/// 一批最多几样。
pub const MAX_BATCH_ENTRIES: usize = 30;

/// 常用里「最近吃过」往回看多久、最多列几样。
const RECENT_DAYS: i64 = 90;
const RECENT_LIMIT: usize = 24;

/// 一个数是谁给的。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NutrientSource {
    /// 商家菜单、外卖页面或包装上印的。
    Merchant,
    /// AI 估的。
    AiEstimate,
    /// 存进来以后，AI 对着图核对、改过的。
    AiReviewed,
    /// 公开的食物资料（USDA、Open Food Facts）。
    Database,
    /// 用户自己填的或改过的。
    User,
}

impl NutrientSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Merchant => "merchant",
            Self::AiEstimate => "ai_estimate",
            Self::AiReviewed => "ai_reviewed",
            Self::Database => "database",
            Self::User => "user",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct FoodNutrient {
    pub value: f64,
    pub source: NutrientSource,
}

/// 自建菜谱里的一样食材（数已经合进这道菜的营养素，这里只留着给人看和再编辑）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FoodItem {
    pub food_id: String,
    pub grams: f64,
}

/// 一样食物本身：名字、一份是多少、一份的营养。常用和条目共用。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FoodProfile {
    pub name: String,
    pub spec: Option<String>,
    pub category: Option<String>,
    /// 一份是多少，单位见 `portion_unit`（`g` 或 `ml`）。
    pub portion_amount: Option<f64>,
    pub portion_unit: Option<String>,
    /// **一份**的营养素。没有的不出现。
    pub nutrients: BTreeMap<String, FoodNutrient>,
    pub items: Vec<FoodItem>,
    pub barcode: Option<String>,
}

/// 要保存的一条。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodEntryInput {
    #[serde(flatten)]
    pub profile: FoodProfile,
    /// `breakfast` / `lunch` / `dinner` / `snack`。
    pub meal_type: String,
    /// 进食时间，RFC 3339 带时区；归到这个时区的那一天。
    pub eaten_at: String,
    /// 点了 / 盛了几份。
    pub servings: f64,
    /// 实际吃下百分之几。
    pub eaten_percent: f64,
    /// AI 对自己读数的把握：`low` / `medium` / `high`。
    #[serde(default)]
    pub confidence: Option<String>,
    /// 从哪个入口记的：`manual` / `favorite` / `barcode` / `ai_paste` / `mcp`。
    pub origin: String,
}

/// 库里的一条。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodLocalEntry {
    pub id: i64,
    pub batch_id: i64,
    pub date: String,
    #[serde(flatten)]
    pub input: FoodEntryInput,
    /// 这一批的图，没有为空。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub photo_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodSaved {
    pub batch_id: i64,
    pub ids: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodFavorite {
    pub id: i64,
    #[serde(flatten)]
    pub profile: FoodProfile,
}

/// 「常用」页：收藏的和最近吃过的。
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct FoodQuickList {
    pub favorites: Vec<FoodFavorite>,
    pub recent: Vec<FoodProfile>,
}

/// 这一条为什么不收。界面按 [`Self::code`] 出文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FoodRejected {
    Empty,
    Name,
    Time,
    Future,
    Amount,
    Range,
    Field,
}

impl FoodRejected {
    pub fn code(self) -> &'static str {
        match self {
            Self::Empty => "err.food.empty",
            Self::Name => "err.food.name",
            Self::Time => "err.food.time",
            Self::Future => "err.food.future",
            Self::Amount => "err.food.amount",
            Self::Range => "err.food.range",
            Self::Field => "err.food.field",
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Empty => "一样食物都没有",
            Self::Name => "写上吃了什么（最多 120 个字）",
            Self::Time => "进食时间要写成带时区的 RFC 3339",
            Self::Future => "不能记在以后的日子",
            Self::Amount => "份数要在 0.1–50 之间，实际吃下的比例要在 1–100 之间",
            Self::Range => "营养数值超出了合理范围",
            Self::Field => "有一项的写法不认识（餐次、大类、来源、单位或营养素名）",
        }
    }
}

impl From<FoodRejected> for ZeppBridgeError {
    fn from(rejected: FoodRejected) -> Self {
        Self::ConfigError(rejected.message().into())
    }
}

type Checked<T> = std::result::Result<T, FoodRejected>;

fn trimmed(text: &Option<String>, max: usize) -> Checked<Option<String>> {
    let Some(text) = text.as_deref().map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    if text.chars().count() > max || text.chars().any(char::is_control) {
        return Err(FoodRejected::Field);
    }
    Ok(Some(text.to_string()))
}

impl FoodProfile {
    fn checked(&self) -> Checked<Self> {
        let name = trimmed(&Some(self.name.clone()), 120)
            .map_err(|_| FoodRejected::Name)?
            .ok_or(FoodRejected::Name)?;
        let portion_unit = trimmed(&self.portion_unit, 8)?;
        if portion_unit
            .as_deref()
            .is_some_and(|u| u != "g" && u != "ml")
        {
            return Err(FoodRejected::Field);
        }
        if self
            .portion_amount
            .is_some_and(|v| !v.is_finite() || v <= 0.0 || v > 20_000.0)
        {
            return Err(FoodRejected::Range);
        }
        for (name, nutrient) in &self.nutrients {
            let Some((_, _, max)) = FOOD_NUTRIENTS.iter().find(|(known, _, _)| known == name)
            else {
                return Err(FoodRejected::Field);
            };
            if !nutrient.value.is_finite() || nutrient.value < 0.0 || nutrient.value > *max {
                return Err(FoodRejected::Range);
            }
        }
        if self.items.len() > 40
            || self.items.iter().any(|item| {
                !item.grams.is_finite()
                    || item.grams <= 0.0
                    || item.grams > 20_000.0
                    || item.food_id.chars().count() > 40
            })
        {
            return Err(FoodRejected::Field);
        }
        Ok(Self {
            name,
            spec: trimmed(&self.spec, 200)?,
            // 不认识的大类只影响配图，不为它拒收一餐。
            category: self
                .category
                .clone()
                .filter(|c| FOOD_CATEGORIES.contains(&c.as_str())),
            // 有量才有单位，有单位才有量。
            portion_amount: portion_unit.as_ref().and(self.portion_amount),
            portion_unit: self.portion_amount.and(portion_unit),
            nutrients: self.nutrients.clone(),
            items: self.items.clone(),
            barcode: self
                .barcode
                .clone()
                .filter(|b| super::food_products::valid_barcode(b)),
        })
    }
}

impl FoodEntryInput {
    /// 查一遍并整理好。返回这条归哪一天。
    fn checked(&self, today: NaiveDate) -> Checked<(Self, DateTime<FixedOffset>)> {
        let at = DateTime::parse_from_rfc3339(&self.eaten_at).map_err(|_| FoodRejected::Time)?;
        if at.date_naive() > today {
            return Err(FoodRejected::Future);
        }
        let within =
            |value: f64, low: f64, high: f64| value.is_finite() && value >= low && value <= high;
        if !within(self.servings, 0.1, 50.0) || !within(self.eaten_percent, 1.0, 100.0) {
            return Err(FoodRejected::Amount);
        }
        if !MEAL_TYPES.contains(&self.meal_type.as_str())
            || !["manual", "favorite", "barcode", "ai_paste", "mcp"].contains(&self.origin.as_str())
            || self
                .confidence
                .as_deref()
                .is_some_and(|c| !["low", "medium", "high"].contains(&c))
        {
            return Err(FoodRejected::Field);
        }
        Ok((
            Self {
                profile: self.profile.checked()?,
                ..self.clone()
            },
            at,
        ))
    }
}

impl FoodLocalEntry {
    /// 实际吃下的某一项。没有读数为 `None`。
    pub fn eaten(&self, nutrient: &str) -> Option<f64> {
        let value = self.input.profile.nutrients.get(nutrient)?.value;
        let eaten = value * self.input.servings * self.input.eaten_percent / 100.0;
        Some((eaten * 100.0).round() / 100.0)
    }

    pub fn key(&self) -> String {
        format!("local:{}", self.id)
    }

    /// 和 Zepp 的条目同一个形状，好走同一条合并。
    pub(super) fn to_record(&self) -> FoodRecord {
        let at = DateTime::parse_from_rfc3339(&self.input.eaten_at)
            .ok()
            .map(|at| at.with_timezone(&Utc));
        let profile = &self.input.profile;
        FoodRecord {
            entry: FoodEntry {
                date: self.date.clone(),
                food_log_id: None,
                food_name: Some(profile.name.clone()),
                food_text: profile.spec.clone(),
                meal_type: Some(self.input.meal_type.clone()),
                mealtime: at.map(|at| at.to_rfc3339()),
                measure_weight: None,
                nutrients: profile
                    .nutrients
                    .keys()
                    .filter_map(|name| Some((name.clone(), self.eaten(name)?)))
                    .collect(),
                entry_key: Some(self.key()),
                nutrient_sources: profile
                    .nutrients
                    .iter()
                    .map(|(name, nutrient)| (name.clone(), nutrient.source.as_str().to_string()))
                    .collect(),
                eaten_percent: Some(self.input.eaten_percent),
            },
            at,
            listed: true,
        }
    }
}

/// `local:12` → 12。
pub fn parse_local_key(key: &str) -> Option<i64> {
    key.strip_prefix("local:")?.parse().ok()
}

fn json_text<T: Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|error| ZeppBridgeError::ParseError(error.to_string()))
}

const PROFILE_COLUMNS: &str =
    "name, spec, category, portion_amount, portion_unit, nutrients_json, items_json, barcode";

/// 从 `offset` 列起的八列 [`PROFILE_COLUMNS`]。
fn profile_from_row(row: &Row, offset: usize) -> rusqlite::Result<FoodProfile> {
    fn parse<T: serde::de::DeserializeOwned + Default>(
        text: String,
        column: usize,
    ) -> rusqlite::Result<T> {
        serde_json::from_str(&text).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                column,
                rusqlite::types::Type::Text,
                Box::new(error),
            )
        })
    }
    Ok(FoodProfile {
        name: row.get(offset)?,
        spec: row.get(offset + 1)?,
        category: row.get(offset + 2)?,
        portion_amount: row.get(offset + 3)?,
        portion_unit: row.get(offset + 4)?,
        nutrients: parse(row.get(offset + 5)?, offset + 5)?,
        items: parse(row.get(offset + 6)?, offset + 6)?,
        barcode: row.get(offset + 7)?,
    })
}

fn entry_from_row(row: &Row) -> rusqlite::Result<FoodLocalEntry> {
    Ok(FoodLocalEntry {
        id: row.get(0)?,
        batch_id: row.get(1)?,
        date: row.get(2)?,
        input: FoodEntryInput {
            eaten_at: row.get(3)?,
            meal_type: row.get(4)?,
            servings: row.get(5)?,
            eaten_percent: row.get(6)?,
            confidence: row.get(7)?,
            origin: row.get(8)?,
            profile: profile_from_row(row, 10)?,
        },
        photo_id: row.get(9)?,
    })
}

fn entry_sql(condition: &str) -> String {
    let columns = PROFILE_COLUMNS
        .split(", ")
        .map(|column| format!("e.{column}"))
        .collect::<Vec<_>>()
        .join(", ");
    format!(
        "SELECT e.id, e.import_batch_id, e.date, e.eaten_at, e.meal_type, e.servings, e.eaten_percent,
                e.confidence, e.origin, p.id, {columns}
           FROM food_local_entries e LEFT JOIN food_photos p ON p.import_batch_id = e.import_batch_id
          WHERE {condition}"
    )
}

impl Database {
    /// 已经在事务里就接着用（提交和「内容变了」归外面），否则自己开一个。
    fn in_food_transaction<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        if !self.conn.is_autocommit() {
            return work();
        }
        let transaction = self.conn.unchecked_transaction()?;
        let value = work()?;
        transaction.commit()?;
        super::note_content_change();
        Ok(value)
    }

    fn refresh_food_day_texts<'a>(&self, dates: impl IntoIterator<Item = &'a str>) -> Result<()> {
        let mut dates: Vec<&str> = dates.into_iter().collect();
        dates.sort_unstable();
        dates.dedup();
        for date in dates {
            if let Ok(date) = NaiveDate::parse_from_str(date, "%Y-%m-%d") {
                self.refresh_food_days(Some((date, date)), None)?;
            }
        }
        Ok(())
    }

    /// 记一餐：一次保存是一批。`photo` 是已经写进数据目录的那张图（见 [`super::food_photos`]）。
    pub fn save_food_entries(
        &self,
        entries: &[FoodEntryInput],
        photo: Option<&StoredPhoto>,
        now: DateTime<Utc>,
    ) -> Result<std::result::Result<FoodSaved, FoodRejected>> {
        if entries.is_empty() || entries.len() > MAX_BATCH_ENTRIES {
            return Ok(Err(FoodRejected::Empty));
        }
        let today = now.with_timezone(&Local).date_naive();
        let checked: Checked<Vec<_>> = entries.iter().map(|entry| entry.checked(today)).collect();
        let checked = match checked {
            Ok(checked) => checked,
            Err(rejected) => return Ok(Err(rejected)),
        };
        let saved = self.in_food_transaction(|| {
            self.conn.execute(
                "INSERT INTO import_batches(source, file_name, imported_at, added, duplicates, unreadable, health_added)
                 VALUES('manual', NULL, ?1, 0, 0, 0, ?2)",
                params![now.to_rfc3339(), checked.len() as i64],
            )?;
            let batch_id = self.conn.last_insert_rowid();
            let mut ids = Vec::new();
            for (entry, at) in &checked {
                ids.push(self.insert_food_entry(batch_id, entry, at, now)?);
            }
            if let Some(photo) = photo {
                self.insert_food_photo(batch_id, photo, now)?;
            }
            let dates: Vec<String> =
                checked.iter().map(|(_, at)| at.date_naive().to_string()).collect();
            self.refresh_food_day_texts(dates.iter().map(String::as_str))?;
            Ok(FoodSaved { batch_id, ids })
        })?;
        Ok(Ok(saved))
    }

    fn insert_food_entry(
        &self,
        batch_id: i64,
        entry: &FoodEntryInput,
        at: &DateTime<FixedOffset>,
        now: DateTime<Utc>,
    ) -> Result<i64> {
        let profile = &entry.profile;
        self.conn.execute(
            &format!(
                "INSERT INTO food_local_entries(import_batch_id, date, eaten_at, meal_type, servings,
                    eaten_percent, confidence, origin, created_at, updated_at, {PROFILE_COLUMNS})
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)"
            ),
            params![
                batch_id,
                at.date_naive().to_string(),
                at.to_rfc3339(),
                entry.meal_type,
                entry.servings,
                entry.eaten_percent,
                entry.confidence,
                entry.origin,
                now.to_rfc3339(),
                profile.name,
                profile.spec,
                profile.category,
                profile.portion_amount,
                profile.portion_unit,
                json_text(&profile.nutrients)?,
                json_text(&profile.items)?,
                profile.barcode,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// 改一条自己记的。找不到为 `None`。入口（`origin`）保持原来的。
    pub fn update_food_entry(
        &self,
        id: i64,
        entry: &FoodEntryInput,
        now: DateTime<Utc>,
    ) -> Result<std::result::Result<Option<FoodLocalEntry>, FoodRejected>> {
        let (entry, at) = match entry.checked(now.with_timezone(&Local).date_naive()) {
            Ok(checked) => checked,
            Err(rejected) => return Ok(Err(rejected)),
        };
        let Some(before) = self.food_local_entry(id)? else {
            return Ok(Ok(None));
        };
        let date = at.date_naive().to_string();
        let profile = &entry.profile;
        self.in_food_transaction(|| {
            self.conn.execute(
                "UPDATE food_local_entries SET date = ?2, eaten_at = ?3, meal_type = ?4, servings = ?5,
                    eaten_percent = ?6, confidence = ?7, updated_at = ?8, name = ?9, spec = ?10,
                    category = ?11, portion_amount = ?12, portion_unit = ?13, nutrients_json = ?14,
                    items_json = ?15, barcode = ?16
                  WHERE id = ?1",
                params![
                    id,
                    date,
                    at.to_rfc3339(),
                    entry.meal_type,
                    entry.servings,
                    entry.eaten_percent,
                    entry.confidence,
                    now.to_rfc3339(),
                    profile.name,
                    profile.spec,
                    profile.category,
                    profile.portion_amount,
                    profile.portion_unit,
                    json_text(&profile.nutrients)?,
                    json_text(&profile.items)?,
                    profile.barcode,
                ],
            )?;
            self.refresh_food_day_texts([before.date.as_str(), date.as_str()])
        })?;
        Ok(Ok(self.food_local_entry(id)?))
    }

    pub fn food_local_entry(&self, id: i64) -> Result<Option<FoodLocalEntry>> {
        Ok(self
            .conn
            .prepare_cached(&entry_sql("e.id = ?1"))?
            .query_row([id], entry_from_row)
            .optional()?)
    }

    /// 日期在 `first`..=`last` 之间的全部本机条目。
    pub(super) fn food_local_between(
        &self,
        first: &str,
        last: &str,
    ) -> Result<Vec<FoodLocalEntry>> {
        let mut stmt = self.conn.prepare_cached(&entry_sql(
            "e.date >= ?1 AND e.date <= ?2 ORDER BY e.eaten_at, e.id",
        ))?;
        let rows = stmt.query_map([first, last], entry_from_row)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// 删一条自己记的。这一批最后一条也删了，就等于撤销这一批。返回要从磁盘上删掉的图。
    pub fn delete_food_entry(&self, id: i64, now: DateTime<Utc>) -> Result<Option<Vec<String>>> {
        let Some(entry) = self.food_local_entry(id)? else {
            return Ok(None);
        };
        let photos = self.in_food_transaction(|| {
            self.conn
                .execute("DELETE FROM food_local_entries WHERE id = ?1", [id])?;
            self.conn.execute(
                "DELETE FROM food_hidden WHERE entry_key = ?1",
                [entry.key()],
            )?;
            let left: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM food_local_entries WHERE import_batch_id = ?1)",
                [entry.batch_id],
                |row| row.get(0),
            )?;
            let photos = if left {
                Vec::new()
            } else {
                self.conn.execute(
                    "UPDATE import_batches SET undone_at = ?2 WHERE id = ?1 AND undone_at IS NULL",
                    params![entry.batch_id, now.to_rfc3339()],
                )?;
                self.drop_food_photo(entry.batch_id)?
            };
            self.refresh_food_day_texts([entry.date.as_str()])?;
            Ok(photos)
        })?;
        Ok(Some(photos))
    }

    /// 撤销一次保存：这一批的条目和图一起走，合计回到没记之前。返回要从磁盘上删掉的图；
    /// 不是饮食批次、或者已经撤过，为 `None`。
    pub fn undo_food_batch(
        &self,
        batch_id: i64,
        now: DateTime<Utc>,
    ) -> Result<Option<Vec<String>>> {
        let photos = self.in_food_transaction(|| {
            let Some(photos) = self.drop_food_batch(batch_id)? else {
                return Ok(None);
            };
            self.conn.execute(
                "UPDATE import_batches SET undone_at = ?2 WHERE id = ?1 AND undone_at IS NULL",
                params![batch_id, now.to_rfc3339()],
            )?;
            Ok(Some(photos))
        })?;
        Ok(photos)
    }

    /// 删掉一批的条目和图的登记，重算涉及的日子。在调用方的事务里跑。
    pub(super) fn drop_food_batch(&self, batch_id: i64) -> Result<Option<Vec<String>>> {
        let rows: Vec<(i64, String)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, date FROM food_local_entries WHERE import_batch_id = ?1")?;
            let rows = stmt.query_map([batch_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        if rows.is_empty() {
            return Ok(None);
        }
        for (id, _) in &rows {
            self.conn.execute(
                "DELETE FROM food_hidden WHERE entry_key = ?1",
                [format!("local:{id}")],
            )?;
        }
        self.conn.execute(
            "DELETE FROM food_local_entries WHERE import_batch_id = ?1",
            [batch_id],
        )?;
        let photos = self.drop_food_photo(batch_id)?;
        self.refresh_food_day_texts(rows.iter().map(|(_, date)| date.as_str()))?;
        Ok(Some(photos))
    }

    /// 这个条码以前是怎么记的：用户最近一次记下的那份，没记过就看常用。
    pub fn known_food_barcode(&self, barcode: &str) -> Result<Option<FoodProfile>> {
        for table in ["food_local_entries", "food_favorites"] {
            let found = self
                .conn
                .query_row(
                    &format!(
                        "SELECT {PROFILE_COLUMNS} FROM {table} WHERE barcode = ?1 ORDER BY id DESC LIMIT 1"
                    ),
                    [barcode],
                    |row| profile_from_row(row, 0),
                )
                .optional()?;
            if found.is_some() {
                return Ok(found);
            }
        }
        Ok(None)
    }

    /// 常用：收藏的，和最近吃过的（同名只留最近一次，收藏过的不再列），吃得越多越靠前。
    pub fn food_quick_list(&self, today: NaiveDate) -> Result<FoodQuickList> {
        let favorites: Vec<FoodFavorite> = {
            let mut stmt = self.conn.prepare(&format!(
                "SELECT id, {PROFILE_COLUMNS} FROM food_favorites ORDER BY id DESC"
            ))?;
            let rows = stmt.query_map([], |row| {
                Ok(FoodFavorite {
                    id: row.get(0)?,
                    profile: profile_from_row(row, 1)?,
                })
            })?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        let since = (today - chrono::Duration::days(RECENT_DAYS)).to_string();
        let mut recent: Vec<(FoodProfile, usize)> = Vec::new();
        for entry in self
            .food_local_between(&since, "9999-12-31")?
            .into_iter()
            .rev()
        {
            let profile = entry.input.profile;
            let same =
                |other: &FoodProfile| other.name == profile.name && other.spec == profile.spec;
            if favorites.iter().any(|favorite| same(&favorite.profile)) {
                continue;
            }
            match recent.iter_mut().find(|(other, _)| same(other)) {
                Some((_, times)) => *times += 1,
                None => recent.push((profile, 1)),
            }
        }
        // 稳定排序：次数一样的仍是最近吃过的在前。
        recent.sort_by_key(|(_, times)| std::cmp::Reverse(*times));
        recent.truncate(RECENT_LIMIT);
        Ok(FoodQuickList {
            favorites,
            recent: recent.into_iter().map(|(profile, _)| profile).collect(),
        })
    }

    /// 收藏一样。同名同规格的已经在里面就更新它。
    pub fn save_food_favorite(
        &self,
        profile: &FoodProfile,
        now: DateTime<Utc>,
    ) -> Result<std::result::Result<i64, FoodRejected>> {
        let profile = match profile.checked() {
            Ok(profile) => profile,
            Err(rejected) => return Ok(Err(rejected)),
        };
        let id = self.in_food_transaction(|| {
            self.conn.execute(
                "DELETE FROM food_favorites WHERE name = ?1 AND spec IS ?2",
                params![profile.name, profile.spec],
            )?;
            self.conn.execute(
                &format!(
                    "INSERT INTO food_favorites({PROFILE_COLUMNS}, created_at)
                     VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)"
                ),
                params![
                    profile.name,
                    profile.spec,
                    profile.category,
                    profile.portion_amount,
                    profile.portion_unit,
                    json_text(&profile.nutrients)?,
                    json_text(&profile.items)?,
                    profile.barcode,
                    now.to_rfc3339(),
                ],
            )?;
            Ok(self.conn.last_insert_rowid())
        })?;
        Ok(Ok(id))
    }

    pub fn delete_food_favorite(&self, id: i64) -> Result<bool> {
        Ok(self
            .conn
            .execute("DELETE FROM food_favorites WHERE id = ?1", [id])?
            > 0)
    }
}

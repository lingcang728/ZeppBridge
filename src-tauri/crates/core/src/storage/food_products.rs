//! 条码查到的商品：解析 Open Food Facts 的回包、存在本机（v67 `food_products`）。
//!
//! 联网在 [`crate::food_lookup`]。查过一次就存着，再扫同一个条码不用联网。商品资料按 ODbL 授权，
//! 界面和 `NOTICE` 都注明出处。每 100 克 / 100 毫升的营养素，商品页没填的就是没有，不补 0。

use super::Database;
use crate::models::error::Result;
use crate::models::ZeppBridgeError;
use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodProduct {
    pub barcode: String,
    pub name: Option<String>,
    pub brand: Option<String>,
    /// 包装上印的净含量，原样。
    pub quantity: Option<String>,
    /// `g` 或 `ml`：下面这些数是每 100 克还是每 100 毫升。
    pub unit: String,
    /// 整包多少（换算成 `unit`），商品页没填为空。
    pub package_amount: Option<f64>,
    /// 包装上的一份多少，没填为空。
    pub serving_amount: Option<f64>,
    /// 每 100 `unit` 的营养素，键和饮食条目一样。
    pub per_100: BTreeMap<String, f64>,
}

/// EAN-8、UPC-A、EAN-13、GTIN-14：位数和校验位都要对。
pub fn valid_barcode(code: &str) -> bool {
    if !matches!(code.len(), 8 | 12 | 13 | 14) || !code.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    let sum: u32 = code
        .bytes()
        .rev()
        .enumerate()
        .map(|(index, digit)| u32::from(digit - b'0') * if index % 2 == 1 { 3 } else { 1 })
        .sum();
    sum.is_multiple_of(10)
}

/// 有的字段是数字，有的是写成字符串的数字。
fn number(value: Option<&Value>) -> Option<f64> {
    let value = value?;
    value
        .as_f64()
        .or_else(|| value.as_str()?.trim().parse().ok())
        .filter(|v| v.is_finite())
}

fn text(value: Option<&Value>) -> Option<String> {
    let text: String = value?
        .as_str()?
        .chars()
        .filter(|c| !c.is_control())
        .take(120)
        .collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

/// 读一份 API v2 的商品回包。`None` 是库里没有这个条码。
pub fn parse_product(barcode: &str, body: &Value) -> Option<FoodProduct> {
    if number(body.get("status")) != Some(1.0) {
        return None;
    }
    let product = body.get("product")?.as_object()?;
    let nutriments = product.get("nutriments").and_then(Value::as_object);
    let per_100 = |key: &str| number(nutriments.and_then(|map| map.get(&format!("{key}_100g"))));
    // 热量优先用 kcal；只填了千焦的换算（1 kcal = 4.184 kJ）。
    let calories = per_100("energy-kcal").or_else(|| {
        per_100("energy-kj")
            .or_else(|| per_100("energy"))
            .map(|kj| (kj / 4.184 * 10.0).round() / 10.0)
    });
    // 每 100 克里不可能超过这么多，超了就是填错的。
    let nutrients = [
        ("intake_calories", calories, 900.0),
        ("intake_protein_g", per_100("proteins"), 100.0),
        ("intake_fat_g", per_100("fat"), 100.0),
        ("intake_carbs_g", per_100("carbohydrates"), 100.0),
        ("fiber_g", per_100("fiber"), 100.0),
    ];
    let liquid = [
        product.get("product_quantity_unit"),
        product.get("serving_quantity_unit"),
    ]
    .into_iter()
    .flatten()
    .find_map(Value::as_str)
    .is_some_and(|unit| unit.eq_ignore_ascii_case("ml"));
    let amount =
        |key: &str| number(product.get(key)).filter(|value| *value > 0.0 && *value <= 20_000.0);
    Some(FoodProduct {
        barcode: barcode.to_string(),
        name: text(product.get("product_name")),
        brand: text(product.get("brands")).map(|brands| {
            brands
                .split(',')
                .next()
                .unwrap_or_default()
                .trim()
                .to_string()
        }),
        quantity: text(product.get("quantity")),
        unit: if liquid { "ml" } else { "g" }.to_string(),
        package_amount: amount("product_quantity"),
        serving_amount: amount("serving_quantity"),
        per_100: nutrients
            .into_iter()
            .filter_map(|(name, value, max)| {
                let value = value.filter(|v| (0.0..=max).contains(v))?;
                Some((name.to_string(), value))
            })
            .collect(),
    })
}

impl Database {
    /// 本机存过的商品。
    pub fn cached_food_product(&self, barcode: &str) -> Result<Option<FoodProduct>> {
        let text: Option<String> = self
            .conn
            .query_row(
                "SELECT product_json FROM food_products WHERE barcode = ?1",
                [barcode],
                |row| row.get(0),
            )
            .optional()?;
        // 以后改了形状、旧的读不出来，就当没存过，重查一次。
        Ok(text.and_then(|text| serde_json::from_str(&text).ok()))
    }

    pub fn cache_food_product(&self, product: &FoodProduct, now: DateTime<Utc>) -> Result<()> {
        let text = serde_json::to_string(product)
            .map_err(|error| ZeppBridgeError::ParseError(error.to_string()))?;
        self.conn.execute(
            "INSERT OR REPLACE INTO food_products(barcode, product_json, fetched_at) VALUES(?1, ?2, ?3)",
            params![product.barcode, text, now.to_rfc3339()],
        )?;
        Ok(())
    }
}

//! 按条码查商品：Open Food Facts 的公开接口。
//!
//! 只在用户点「查询」时请求一次，发出去的只有条码；要哪些字段是写死的，不带界面语言、账号或任何
//! 用户信息，不带 cookie。User-Agent 按对方要求写明是哪个应用。商品读取的限额是每分钟 15 次，
//! 这里自己先数着，超了直接报忙，不去撞对方的限流。

use crate::connectors::read_json_limited;
use crate::storage::food_products::{parse_product, valid_barcode, FoodProduct};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const HOST: &str = "https://world.openfoodfacts.org";
const FIELDS: &str = "product_name,brands,quantity,product_quantity,product_quantity_unit,serving_quantity,serving_quantity_unit,nutriments";
const USER_AGENT: &str = concat!(
    "ZeppBridge/",
    env!("CARGO_PKG_VERSION"),
    " (https://zeppbridge.com)"
);
const TIMEOUT: Duration = Duration::from_secs(15);
const MAX_BYTES: usize = 2 * 1024 * 1024;
const PER_MINUTE: usize = 15;

static RECENT: Mutex<Vec<Instant>> = Mutex::new(Vec::new());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LookupError {
    Barcode,
    NotFound,
    Busy,
    Network,
}

impl LookupError {
    pub fn code(self) -> &'static str {
        match self {
            Self::Barcode => "err.food.barcode",
            Self::NotFound => "err.food.product_missing",
            Self::Busy => "err.food.lookup_busy",
            Self::Network => "err.food.lookup_network",
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Barcode => "条码不对，核对一下数字",
            Self::NotFound => "Open Food Facts 里还没有这个商品",
            Self::Busy => "Open Food Facts 现在忙，过一分钟再试",
            Self::Network => "连不上 Open Food Facts，稍后再试",
        }
    }
}

/// 最近一分钟还查得了就记一次，返回能不能查。
fn take_turn(recent: &mut Vec<Instant>, now: Instant) -> bool {
    recent.retain(|at| now.duration_since(*at) < Duration::from_secs(60));
    let free = recent.len() < PER_MINUTE;
    if free {
        recent.push(now);
    }
    free
}

fn product_url(barcode: &str) -> String {
    format!("{HOST}/api/v2/product/{barcode}?fields={FIELDS}")
}

pub async fn lookup(barcode: &str) -> Result<FoodProduct, LookupError> {
    if !valid_barcode(barcode) {
        return Err(LookupError::Barcode);
    }
    if !take_turn(
        &mut RECENT.lock().unwrap_or_else(|e| e.into_inner()),
        Instant::now(),
    ) {
        return Err(LookupError::Busy);
    }
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(TIMEOUT)
        .build()
        .map_err(|_| LookupError::Network)?;
    let response = client
        .get(product_url(barcode))
        .send()
        .await
        .map_err(|_| LookupError::Network)?;
    match response.status().as_u16() {
        404 => return Err(LookupError::NotFound),
        // 超限额时对方回 429 或 503。
        429 | 503 => return Err(LookupError::Busy),
        status if !(200..300).contains(&status) => return Err(LookupError::Network),
        _ => {}
    }
    let body = read_json_limited(response, MAX_BYTES)
        .await
        .map_err(|_| LookupError::Network)?;
    parse_product(barcode, &body).ok_or(LookupError::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_request_carries_the_barcode_and_nothing_about_the_user() {
        assert_eq!(
            product_url("4006381333931"),
            format!("https://world.openfoodfacts.org/api/v2/product/4006381333931?fields={FIELDS}")
        );
        assert!(USER_AGENT.starts_with("ZeppBridge/"));
        assert!(!USER_AGENT.contains('@'));
    }

    #[test]
    fn the_sixteenth_lookup_in_a_minute_waits() {
        let start = Instant::now();
        let mut recent = Vec::new();
        for _ in 0..PER_MINUTE {
            assert!(take_turn(&mut recent, start));
        }
        assert!(!take_turn(&mut recent, start + Duration::from_secs(59)));
        assert!(take_turn(&mut recent, start + Duration::from_secs(60)));
    }
}

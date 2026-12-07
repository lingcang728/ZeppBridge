use serde::Deserialize;
use std::sync::OnceLock;

const CATALOG_JSON: &str = include_str!("../../../../src/assets/devices/catalog.json");

#[allow(dead_code)]
#[derive(Debug, Clone, Deserialize)]
pub struct CatalogDocument {
    pub version: u32,
    pub checked_at: String,
    pub sources: Vec<String>,
    pub devices: Vec<CatalogEntry>,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Deserialize)]
pub struct CatalogEntry {
    pub catalog_id: String,
    pub canonical_name: String,
    pub display_name: String,
    #[serde(default)]
    pub name_zh: Option<String>,
    pub kind: String,
    /// 产品料号（`A2322` 这一类）。**不是** `deviceSource`。
    #[serde(default)]
    pub model_codes: Vec<String>,
    /// Zepp 设备列表里的 `deviceSource` 数字。
    ///
    /// 有些账号的设备响应里连一个产品名字段都没有，只剩这些数字（issue #4）。
    /// 3.1.1 起以 Zepp 官方开发者文档的 deviceSource 对照表为准，另加官方表之前
    /// 由用户指认汇总、已冻结的一小批（来源和规则见 `scripts/assets/build-device-catalog.py`）：
    ///
    /// * 只收 `deviceSource`，**绝不收 `deviceType`** —— 后者是族码（0 = 表 / 手环、
    ///   1 = 体脂秤），光是 0 一个值就横跨二十款表；
    /// * 低位段（< 1_000_000）只收官方给的：官方表列出的（老表本来就是低位，如 418 = T-Rex 2），
    ///   或 Zepp 设备元数据接口核过的（102 = 小米体脂秤 2、104 = Amazfit 体脂秤）。
    ///
    /// 同一款表有多个相邻数字是正常的：低位是配色 / 尺寸 / 国行变体。
    #[serde(default)]
    pub device_source_codes: Vec<i64>,
    /// `device_source_codes` 里来自官方对照表的那些。
    #[serde(default)]
    pub device_source_official: Vec<i64>,
    pub aliases: Vec<String>,
    pub region: Vec<String>,
    pub status: String,
    pub supported: bool,
    #[serde(default)]
    pub canonical_device_key: Option<String>,
    #[serde(default)]
    pub official_page: Option<String>,
    pub official_url: String,
    #[serde(default)]
    pub image_source_url: Option<String>,
    #[serde(default)]
    pub asset_source: Option<String>,
    #[serde(default)]
    pub image_key: Option<String>,
    #[serde(default)]
    pub asset_hash: Option<String>,
    pub checked_at: String,
    pub provenance: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogMatchStatus {
    Exact,
    Alias,
}

#[derive(Debug, Clone)]
pub struct CatalogMatch<'a> {
    pub entry: &'a CatalogEntry,
    pub status: CatalogMatchStatus,
}

#[derive(Debug, Default)]
pub struct CatalogMatchInput<'a> {
    /// 设备响应里的 `deviceSource` 数字。只放 `deviceSource`，不要放
    /// `deviceType` —— 见 `CatalogEntry::device_source_codes`。
    pub device_source_codes: Vec<i64>,
    pub model_codes: Vec<&'a str>,
    pub product_names: Vec<&'a str>,
    pub device_names: Vec<&'a str>,
    pub display_name: Option<&'a str>,
}

fn document() -> &'static CatalogDocument {
    static DOCUMENT: OnceLock<CatalogDocument> = OnceLock::new();
    DOCUMENT.get_or_init(|| {
        serde_json::from_str(CATALOG_JSON).expect("bundled device catalog must be valid JSON")
    })
}

pub fn catalog_entries() -> &'static [CatalogEntry] {
    &document().devices
}

pub fn normalize_model(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .filter(|character| character.is_alphanumeric())
        .collect()
}

fn words(value: &str) -> Vec<String> {
    value
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| word.to_lowercase())
        .collect()
}

fn contains_complete_alias(display_name: &str, alias: &str) -> bool {
    let alias_words = words(alias);
    // A single generic word (for example, "Balance") cannot identify one
    // product from a nickname. Numbered or multi-word aliases are stable.
    if alias_words.len() < 2
        && !alias_words
            .iter()
            .any(|word| word.chars().any(|c| c.is_ascii_digit()))
    {
        return false;
    }
    // Product aliases can be embedded in a user nickname written in CJK
    // characters (for example, "凌苍的T-Rex 3").  The old word-window
    // matcher merged the CJK prefix and the first Latin token, so it never
    // saw the complete alias.  Match the punctuation-free alias while still
    // requiring ASCII boundaries, which rejects near misses such as
    // "T-Rex 30" without inventing a product for arbitrary text.
    let display = normalize_model(display_name);
    let needle = normalize_model(alias);
    if needle.is_empty() {
        return false;
    }
    let mut offset = 0;
    while let Some(found) = display[offset..].find(&needle) {
        let start = offset + found;
        let end = start + needle.len();
        let before = display[..start].chars().next_back();
        let after = display[end..].chars().next();
        let ascii_boundary = |character: Option<char>| {
            character
                .map(|value| !value.is_ascii_alphanumeric())
                .unwrap_or(true)
        };
        if ascii_boundary(before) && ascii_boundary(after) {
            return true;
        }
        offset = start + needle.len();
        if offset >= display.len() {
            break;
        }
    }
    false
}

pub fn match_catalog(input: &CatalogMatchInput<'_>) -> Option<CatalogMatch<'static>> {
    // deviceSource 排在最前：它是这些响应里唯一确切指向某一款表的东西，而
    // 名字类字段在同一批账号上压根不存在。
    for candidate in &input.device_source_codes {
        if let Some(entry) = catalog_entries().iter().find(|entry| {
            entry.supported
                && entry.status == "active"
                && entry.device_source_codes.contains(candidate)
        }) {
            return Some(CatalogMatch {
                entry,
                status: CatalogMatchStatus::Exact,
            });
        }
    }

    for candidate in &input.model_codes {
        let normalized = normalize_model(candidate);
        if normalized.is_empty() {
            continue;
        }
        if let Some(entry) = catalog_entries().iter().find(|entry| {
            entry.supported
                && entry.status == "active"
                && entry
                    .model_codes
                    .iter()
                    .any(|code| normalize_model(code) == normalized)
        }) {
            return Some(CatalogMatch {
                entry,
                status: CatalogMatchStatus::Exact,
            });
        }
    }

    for candidate in input.product_names.iter().chain(input.device_names.iter()) {
        let normalized = normalize_model(candidate);
        if normalized.is_empty() {
            continue;
        }
        if let Some(entry) = catalog_entries().iter().find(|entry| {
            entry.supported
                && entry.status == "active"
                && std::iter::once(&entry.display_name)
                    .chain(entry.aliases.iter())
                    .chain(entry.name_zh.iter())
                    .any(|alias| normalize_model(alias) == normalized)
        }) {
            return Some(CatalogMatch {
                entry,
                status: CatalogMatchStatus::Alias,
            });
        }
    }

    let display_name = input.display_name?;
    catalog_entries()
        .iter()
        .filter(|entry| entry.supported && entry.status == "active")
        .flat_map(|entry| {
            std::iter::once(&entry.display_name)
                .chain(entry.aliases.iter())
                .chain(entry.name_zh.iter())
                .filter_map(move |alias| {
                    contains_complete_alias(display_name, alias)
                        .then_some((alias.split_whitespace().count(), entry))
                })
        })
        .max_by_key(|(length, _)| *length)
        .map(|(_, entry)| CatalogMatch {
            entry,
            status: CatalogMatchStatus::Alias,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn feedback_models_match_names_without_promoting_unconfirmed_sources() {
        for (name, id) in [
            ("Amazfit Pace", "amazfit-pace"),
            ("Pace", "amazfit-pace"),
            ("Helio Core", "amazfit-helio-core"),
        ] {
            let matched = match_catalog(&CatalogMatchInput {
                product_names: vec![name],
                ..Default::default()
            })
            .unwrap();
            assert_eq!(matched.entry.catalog_id, id);
            assert!(matched.entry.device_source_codes.is_empty());
        }
        for code in [62, 400, 9699584] {
            assert!(match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..Default::default()
            })
            .is_none());
        }
    }

    #[test]
    fn catalog_contains_real_devices_and_version() {
        assert!(document().version >= 1);
        assert!(document().checked_at.starts_with("2026-"));
        assert!(catalog_entries()
            .iter()
            .any(|entry| entry.catalog_id == "amazfit-t-rex-3"));
        assert!(catalog_entries()
            .iter()
            .any(|entry| entry.catalog_id == "amazfit-helio-strap"));
        assert!(catalog_entries()
            .iter()
            .any(|entry| entry.catalog_id == "amazfit-helio-ring"));
    }

    #[test]
    fn original_bip_alias_does_not_capture_later_generations() {
        for (name, expected) in [
            ("Bip 1", "amazfit-bip"),
            ("Amazfit Bip", "amazfit-bip"),
            ("Bip 3 Pro", "amazfit-bip-3-pro"),
            ("Amazfit Bip 6", "amazfit-bip-6"),
        ] {
            let matched = match_catalog(&CatalogMatchInput {
                product_names: vec![name],
                ..CatalogMatchInput::default()
            })
            .unwrap();
            assert_eq!(matched.entry.catalog_id, expected);
        }
    }

    /// 用户指认汇总出来的 deviceSource 数字能认出表来。
    ///
    /// 这是 issue #4 那类账号唯一的出路：它们的设备响应里一个产品名字段都没有，
    /// 只剩这些数字，名字类匹配在那里永远是空转。
    #[test]
    fn a_device_source_number_identifies_the_model() {
        for (code, catalog_id) in [
            (8716547_i64, "amazfit-t-rex-3"),
            (9568515, "amazfit-balance-2"),
            (10289410, "amazfit-helio-strap"),
            (10158337, "amazfit-bip-6"),
            (11141379, "amazfit-balance-3"),
            // 2026-09-02 那批反馈里凑够第二份独立报告的三个。
            (10813697, "amazfit-active-max"),
            (11206915, "amazfit-bip-max"),
            (10944771, "amazfit-active-3-premium"),
        ] {
            let matched = match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..CatalogMatchInput::default()
            })
            .unwrap_or_else(|| panic!("deviceSource {code} 应当匹配到型号"));
            assert_eq!(matched.entry.catalog_id, catalog_id, "deviceSource {code}");
            assert_eq!(matched.status, CatalogMatchStatus::Exact);
        }
    }

    /// 同一款表的相邻编号都指向它——低位是配色/尺寸变体。
    #[test]
    fn neighbouring_device_source_numbers_stay_on_the_same_product() {
        for code in [8716544_i64, 8716545, 8716547] {
            let matched = match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..CatalogMatchInput::default()
            })
            .unwrap();
            assert_eq!(matched.entry.catalog_id, "amazfit-t-rex-3");
        }
    }

    /// 目录里绝不能出现族码，低位编号只收官方表列出的。
    ///
    /// `deviceType` 的取值（0、1、7）和官方表之外的低位 `deviceSource`（15、101、
    /// 102、104）在反馈库里都是自相矛盾的：同一个数字被不同用户指认成好几款表
    /// （101–104 其实是体脂秤）。一旦写进目录，装着这类设备的账号都会被认成同一款。
    #[test]
    fn low_codes_come_only_from_the_official_table() {
        for entry in catalog_entries() {
            for code in &entry.device_source_codes {
                assert!(
                    *code >= 1_000_000 || entry.device_source_official.contains(code),
                    "{} 收了官方表之外的低位编号 {code}",
                    entry.catalog_id
                );
            }
            for code in &entry.device_source_official {
                assert!(
                    entry.device_source_codes.contains(code),
                    "{} 的官方编号 {code} 没进匹配表",
                    entry.catalog_id
                );
            }
        }
        for code in [0_i64, 1, 7, 15, 101] {
            assert!(
                match_catalog(&CatalogMatchInput {
                    device_source_codes: vec![code],
                    ..CatalogMatchInput::default()
                })
                .is_none(),
                "{code} 不该匹配到任何型号"
            );
        }
    }

    /// Zepp 自己的设备元数据接口（`/device/settings/meta`，2026-12-07 逐个核对）
    /// 给出的编号：体脂秤两款、Bip、GTS 4 Mini，以及官方表还没列的 T-Rex Dual Solar。
    #[test]
    fn codes_confirmed_by_the_device_metadata_service() {
        for (code, catalog_id) in [
            (102_i64, "mi-body-composition-scale-2"),
            (104, "amazfit-smart-scale"),
            (12, "amazfit-bip"),
            (246, "amazfit-gts-4-mini"),
            (11_403_520, "amazfit-t-rex-dual-solar"),
            (10_486_017, "amazfit-balance-2-xt"),
        ] {
            let matched = match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..CatalogMatchInput::default()
            })
            .unwrap_or_else(|| panic!("{code} 应当匹配到 {catalog_id}"));
            assert_eq!(matched.entry.catalog_id, catalog_id, "{code}");
        }
    }

    /// 官方对照表（docs.zepp.com Device List，2026-11-02 核对）一并裁决了以前
    /// 众包里吵不出结果的编号，也补上了反馈里一直认不出的那几块表。
    #[test]
    fn the_official_table_settles_codes_crowd_reports_could_not() {
        for (code, catalog_id) in [
            // 以前「有分歧不收」的四个。
            (10_813_699_i64, "amazfit-active-max"),
            (11_141_376, "amazfit-balance-3"),
            (7_995_649, "amazfit-gts-4-43mm"),
            (8_454_401, "amazfit-bip-5-46mm"),
            // 3.1.0 韩国用户的 Cheetah 2 Pro、只有名字没有编号的 Cheetah Square。
            (11_010_307, "amazfit-cheetah-2-pro"),
            (8_257_793, "amazfit-cheetah-square"),
            // 官方表里的低位老表。
            (418, "amazfit-t-rex-2-47mm"),
            (254, "amazfit-band-7"),
            (92, "amazfit-gts-2-mini"),
            (68, "amazfit-pop"),
            (244, "amazfit-gtr-2-new-46mm"),
            // 众包冻结前最后收的一个。
            (11_092_225, "amazfit-balance-ultra"),
        ] {
            let found = match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..CatalogMatchInput::default()
            })
            .unwrap_or_else(|| panic!("{code} 应当能匹配到 {catalog_id}"));
            assert_eq!(found.entry.catalog_id, catalog_id, "deviceSource {code}");
            assert_eq!(found.status, CatalogMatchStatus::Exact);
        }
    }

    /// 官方表之前众包收下的编号（官方表没列的）照样认得出：3.1.1 冻结，不删。
    #[test]
    fn frozen_crowd_codes_still_resolve() {
        for (code, catalog_id) in [
            (9_978_112_i64, "amazfit-cheetah-2-ultra"),
            (10_289_411, "amazfit-helio-strap"),
            (8_651_008, "amazfit-helio-ring"),
            (11_145_475, "amazfit-balance-3"),
            (11_272_451, "amazfit-helio-strap-pro"),
            (11_469_059, "amazfit-helio-strap-pro"),
        ] {
            let found = match_catalog(&CatalogMatchInput {
                device_source_codes: vec![code],
                ..CatalogMatchInput::default()
            })
            .unwrap_or_else(|| panic!("{code} 应当能匹配到 {catalog_id}"));
            assert_eq!(found.entry.catalog_id, catalog_id);
            assert!(!found.entry.device_source_official.contains(&code));
        }
    }

    /// 反馈里报过、目录里原来没有卡的型号：能按名字认、能手动指认，但不认领编号。
    #[test]
    fn reported_models_without_codes_are_selectable_by_name() {
        for (name, catalog_id) in [
            ("Amazfit NEO", "amazfit-neo"),
            ("Bip S", "amazfit-bip-s"),
            ("Mi Band 4 NFC", "mi-smart-band-4-nfc"),
            ("Balance 3 Ti", "amazfit-balance-3"),
            ("Zepp E Square", "zepp-e-square"),
        ] {
            let found = match_catalog(&CatalogMatchInput {
                product_names: vec![name],
                ..CatalogMatchInput::default()
            })
            .unwrap_or_else(|| panic!("{name} 应当能匹配到 {catalog_id}"));
            assert_eq!(found.entry.catalog_id, catalog_id);
        }
        for catalog_id in ["amazfit-neo", "amazfit-bip-s", "mi-smart-band-4-nfc"] {
            let entry = catalog_entries()
                .iter()
                .find(|entry| entry.catalog_id == catalog_id)
                .unwrap();
            assert!(entry.device_source_codes.is_empty(), "{catalog_id}");
        }
    }

    /// Balance 2 XT 能被搜到、能被手动指认，哪怕它还没有产品图。
    ///
    /// issue #42：它在型号列表里根本不存在，于是那位用户连手动指认都做不了。
    /// 它是目录里第一个 `image_key` 为空的条目——界面退到内联 SVG 占位图。
    /// 拿 Balance 2 的图顶上去是给用户看一张错的表，比没有图更糟。
    #[test]
    fn balance_2_xt_is_selectable_without_product_art() {
        let entry = catalog_entries()
            .iter()
            .find(|entry| entry.catalog_id == "amazfit-balance-2-xt")
            .expect("Balance 2 XT 应当在目录里");
        assert!(entry.supported && entry.status == "active");
        assert!(entry.image_key.is_none(), "它还没有产品图");
        assert!(entry.asset_hash.is_none());
        // 它是 Balance 2 的零售变体，不是一款新的规范型号。
        assert_eq!(
            entry.canonical_device_key.as_deref(),
            Some("amazfit-balance-2")
        );
        // 10486017 以前众包记在 Balance 2 名下；Zepp 的元数据接口说它是 Balance 2 XT（A2546）。
        assert_eq!(entry.device_source_codes, vec![10_486_017, 10_486_019]);

        let matched = match_catalog(&CatalogMatchInput {
            device_names: vec!["Amazfit Balance 2 XT"],
            ..CatalogMatchInput::default()
        })
        .expect("按名字应当能匹配到 Balance 2 XT");
        assert_eq!(matched.entry.catalog_id, "amazfit-balance-2-xt");
    }

    /// 一个编号只能属于一款表。
    #[test]
    fn every_device_source_number_belongs_to_exactly_one_product() {
        let mut seen: Vec<(i64, &str)> = Vec::new();
        for entry in catalog_entries() {
            for code in &entry.device_source_codes {
                if let Some((_, other)) = seen.iter().find(|(value, _)| value == code) {
                    panic!(
                        "deviceSource {code} 同时挂在 {other} 和 {}",
                        entry.catalog_id
                    );
                }
                seen.push((*code, entry.catalog_id.as_str()));
            }
        }
        assert!(seen.len() >= 20, "写进去的编号太少了: {}", seen.len());
    }

    #[test]
    fn matching_uses_code_then_exact_names_then_complete_display_alias() {
        let exact = match_catalog(&CatalogMatchInput {
            model_codes: vec!["A2323"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(exact.status, CatalogMatchStatus::Exact);
        assert_eq!(exact.entry.catalog_id, "amazfit-t-rex-3");

        let alias = match_catalog(&CatalogMatchInput {
            product_names: vec!["Helio Strap"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(alias.status, CatalogMatchStatus::Alias);
        assert_eq!(alias.entry.catalog_id, "amazfit-helio-strap");

        let display = match_catalog(&CatalogMatchInput {
            display_name: Some("我的 T-Rex 3"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(display.entry.catalog_id, "amazfit-t-rex-3");

        let cjk_t_rex = match_catalog(&CatalogMatchInput {
            display_name: Some("凌苍的T-Rex 3"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(cjk_t_rex.entry.catalog_id, "amazfit-t-rex-3");

        let cjk_helio = match_catalog(&CatalogMatchInput {
            display_name: Some("凌苍的Helio Strap"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(cjk_helio.entry.catalog_id, "amazfit-helio-strap");

        let pro = match_catalog(&CatalogMatchInput {
            product_names: vec!["T-Rex 3 Pro 48mm"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(pro.entry.catalog_id, "amazfit-t-rex-3-pro-48-44mm");

        let ultra = match_catalog(&CatalogMatchInput {
            display_name: Some("我的 Amazfit T-Rex Ultra"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(ultra.entry.catalog_id, "amazfit-t-rex-ultra-47mm");

        let square = match_catalog(&CatalogMatchInput {
            product_names: vec!["Active 2 Square"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(square.entry.catalog_id, "amazfit-active-2-square");

        let bip_pro = match_catalog(&CatalogMatchInput {
            product_names: vec!["Bip 3 Pro"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(bip_pro.entry.catalog_id, "amazfit-bip-3-pro");

        let bip_five = match_catalog(&CatalogMatchInput {
            display_name: Some("我的 Amazfit Bip 5"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(bip_five.entry.catalog_id, "amazfit-bip-5-46mm");

        let bip_six = match_catalog(&CatalogMatchInput {
            display_name: Some("我的 Bip 6"),
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(bip_six.entry.catalog_id, "amazfit-bip-6");

        let black = match_catalog(&CatalogMatchInput {
            product_names: vec!["GTR 4 46mm Black"],
            ..CatalogMatchInput::default()
        })
        .unwrap();
        assert_eq!(black.entry.catalog_id, "amazfit-gtr-4-46mm-black");

        assert!(match_catalog(&CatalogMatchInput {
            display_name: Some("未知手环"),
            ..CatalogMatchInput::default()
        })
        .is_none());

        assert!(match_catalog(&CatalogMatchInput {
            product_names: vec!["Helio Armband"],
            ..CatalogMatchInput::default()
        })
        .is_none());
    }
}

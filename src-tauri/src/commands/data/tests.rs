use super::*;

use crate::models::{DeviceMatchStatus, DeviceProfile};
use serde_json::json;
use std::fs;

#[test]
fn nested_identity_and_helio_name_survive_empty_outer_metadata() {
    let profiles = parse_device_profiles(&json!({"devices": [{
        "deviceSource": 62, "deviceType": 0,
        "deviceId": null, "productName": "  ",
        "additionalInfo": {"deviceId": "REAL-CORE-ID", "productName": "Helio Core"}
    }]}));
    assert_eq!(profiles.len(), 1);
    assert_eq!(profiles[0].device_id.as_deref(), Some("REAL-CORE-ID"));
    assert_eq!(
        profiles[0].catalog_id.as_deref(),
        Some("amazfit-helio-core")
    );
}

#[test]
fn source_number_does_not_hide_nested_identity_or_merge_two_devices() {
    let profiles = parse_device_profiles(&json!({"devices": [
        {"deviceSource": 10289411, "additionalInfo": {"deviceId": "STRAP-ONE"}},
        {"deviceSource": 10289411, "additionalInfo": {"deviceId": "STRAP-TWO"}}
    ]}));
    assert_eq!(profiles.len(), 2);
    assert_eq!(profiles[0].device_id.as_deref(), Some("STRAP-ONE"));
    assert_eq!(profiles[1].device_id.as_deref(), Some("STRAP-TWO"));
}

#[test]
fn parse_device_profile_reads_additional_info() {
    let value = json!({
        "items": [{
            "deviceId": "A194",
            "displayName": "Amazfit GTR 4",
            "additionalInfo": {
                "productVersion": "3.9.1.2",
                "sn": "2143123A1B23456"
            }
        }]
    });
    let profile = parse_device_profile(&value);
    assert_eq!(profile.name.as_deref(), Some("Amazfit GTR 4"));
    assert_eq!(profile.firmware.as_deref(), Some("3.9.1.2"));
    assert_eq!(profile.serial.as_deref(), Some("2143123A1B23456"));
    assert_eq!(profile.device_id.as_deref(), Some("A194"));
}

#[test]
fn diagnostic_device_report_contains_shapes_but_never_payload_values() {
    let token = "SECRET-APP-TOKEN-DO-NOT-LEAK";
    let serial = "SERIAL-PRIVATE-998877";
    let account = "ACCOUNT-PRIVATE-112233";
    let payload = json!({
        "accountId": account,
        "appToken": token,
        "items": [{
            "deviceId": "MAC-PRIVATE-AA-BB-CC",
            "displayName": "My private nickname",
            "additionalInfo": serde_json::to_string(&json!({
                "productName": "Amazfit Balance 2",
                "productVersion": "6.2.208.7",
                "sn": serial,
                "gps": { "latitude": 31.2345, "longitude": 121.4567 },
                "heartRate": 188,
                "futureSecret": "UNKNOWN-FIELD-VALUE"
            })).unwrap()
        }]
    });
    let report = build_device_diagnostic(&payload);
    let encoded = serde_json::to_string(&report).unwrap();
    for secret in [
        token,
        serial,
        account,
        "MAC-PRIVATE-AA-BB-CC",
        "My private nickname",
        "31.2345",
        "121.4567",
        "188",
        "UNKNOWN-FIELD-VALUE",
    ] {
        assert!(!encoded.contains(secret), "diagnostic leaked {secret}");
    }
    assert!(encoded.contains("additionalInfo"));
    assert!(encoded.contains("productName"));
    // 认出来的设备不再上报型号和固件号（3.1.1）：只留结构。
    assert!(report.candidates.is_empty());
    assert!(!encoded.contains("Amazfit Balance 2"));
    assert!(!encoded.contains("6.2.208.7"));
    assert_eq!(report.id_alias_objects, 1);
    assert_eq!(report.serial_alias_objects, 1);
}

/// 真实反馈（issue #4）里的设备响应形状：整个对象没有任何产品名字段，
/// 只有 `deviceSource` / `deviceType` / `productId` 这类数字。
///
/// 这个用例钉住两件事：目录里没有对应编号时必须诚实地判为未识别（不能
/// 靠猜一个型号来「修好」），以及诊断报告必须带上型号类数字，否则内置
/// 目录永远补不全，这台表对每个用户都会一直是未识别。
///
/// `12340001` 是官方对照表和目录里都没有的编号（`10813699` 已由官方表裁决为
/// Active Max，不能再当「未知编号」用）。
#[test]
fn a_device_response_with_no_product_name_stays_unknown_and_reports_model_numbers() {
    let payload = json!({
        "items": [{
            "deviceId": "0123456789abcdef",
            "deviceSource": 12340001,
            "deviceType": 5,
            "macAddress": "AA:BB:CC:DD:EE:FF",
            "sn": "SERIAL-PRIVATE-998877",
            "firmwareVersion": "6.2.208.7",
            "additionalInfo": serde_json::to_string(&json!({
                "productId": "12340001",
                "productVersion": "6.2.208.7",
                "hardwareVersion": "1.0",
                "btmac": "AA:BB:CC:DD:EE:FF",
                "sn": "SERIAL-PRIVATE-998877"
            })).unwrap()
        }]
    });

    let profile = parse_device_profile(&payload);
    assert_eq!(
        profile.match_status,
        DeviceMatchStatus::Unknown,
        "目录里没有这些编号时不许猜一个型号出来"
    );
    assert!(profile.canonical_name.is_none());
    assert_eq!(profile.firmware.as_deref(), Some("6.2.208.7"));

    let report = build_device_diagnostic(&payload);
    assert_eq!(report.name_field_objects, 0, "这份响应里确实没有名字字段");
    assert_eq!(report.unknown_device_count, 1);
    assert!(
        report
            .model_identifier_hints
            .contains(&"deviceSource:12340001".to_string()),
        "缺了型号编号，内置目录就永远补不上: {:?}",
        report.model_identifier_hints
    );
    // deviceType 是族码，3.1.1 起不再上报。
    assert_eq!(
        report.model_identifier_hints,
        vec!["deviceSource:12340001".to_string()]
    );

    // 型号线索只能是「哪一款」，不能夹带「哪一台」。
    let encoded = serde_json::to_string(&report.model_identifier_hints).unwrap();
    for private in [
        "SERIAL-PRIVATE-998877",
        "AA:BB:CC:DD:EE:FF",
        "0123456789abcdef",
    ] {
        assert!(!encoded.contains(private), "型号线索泄露了 {private}");
    }
}

/// 反馈汇总出来的 deviceSource 一旦进了目录，同款设备就自动认得出来。
///
/// 这是上面那条用例的另一半：未进目录的编号保持未识别；`8716547` 有七份
/// 用户指认，所以现在直接就是 T-Rex 3——用户不必再手动指认一次。整条回路
/// （用户指认 → 反馈库 → 目录 → 自动识别）就是靠这个闭上的。
#[test]
fn a_contributed_device_source_number_is_recognised_without_any_product_name() {
    let payload = json!({
        "items": [{
            "deviceId": "0123456789abcdef",
            "deviceSource": 8716547,
            "deviceType": 0,
            "macAddress": "AA:BB:CC:DD:EE:FF",
            "sn": "SERIAL-PRIVATE-998877",
            "firmwareVersion": "6.2.208.7"
        }]
    });

    let profile = parse_device_profile(&payload);
    assert_eq!(profile.catalog_id.as_deref(), Some("amazfit-t-rex-3"));
    assert_eq!(profile.match_status, DeviceMatchStatus::Exact);
}

/// 认不出型号的体脂秤（`deviceType` = 1）显示成「秤」这一类，不算未识别设备，
/// 也不进反馈报告；反馈库里的 101–104 全是这一类（102、104 已经进了目录，
/// 这里用目录里没有的 101，初代小米体脂秤）。
#[test]
fn an_unmatched_scale_is_labelled_by_family_and_left_out_of_the_report() {
    let payload = json!({
        "items": [
            { "deviceId": "SCALE-PRIVATE-1", "deviceSource": 101, "deviceType": 1 },
            { "deviceId": "WATCH-PRIVATE-1", "deviceSource": 12340001, "deviceType": 0 },
            { "deviceId": "WATCH-PRIVATE-2", "deviceSource": 11010307, "deviceType": 0 }
        ]
    });
    let profiles = parse_device_profiles(&payload);
    assert_eq!(profiles[0].kind.as_deref(), Some("scale"));
    assert_eq!(profiles[0].match_status, DeviceMatchStatus::Unknown);
    assert!(profiles[0].canonical_name.is_none(), "秤只标类，不猜型号");
    assert_eq!(profiles[1].kind, None, "族码 0 不给认不出的表编一个类");
    assert_eq!(
        profiles[2].catalog_id.as_deref(),
        Some("amazfit-cheetah-2-pro")
    );

    let report = build_device_diagnostic(&payload);
    assert_eq!(report.unknown_device_count, 1, "只有那块认不出的表");
    assert_eq!(
        report.model_identifier_hints,
        vec!["deviceSource:12340001".to_string()]
    );
    assert!(report.candidates.is_empty());
}

/// `deviceType` 绝不能用来查目录。
///
/// 反馈库里 `deviceType:0` 一个值横跨二十款表。它和 `deviceSource` 长得像，
/// 就挨着放在同一个 JSON 对象里，很容易被顺手一起喂进匹配器——那样每一台
/// 设备都会被认成同一款。
#[test]
fn device_type_is_never_used_to_look_up_the_catalog() {
    let extra = json!({});
    let item = json!({ "deviceType": 8716547, "deviceSource": 0 });
    assert!(
        device_source_numbers(&item, &extra).is_empty(),
        "deviceType 的值不该被当成 deviceSource"
    );

    let item = json!({ "deviceSource": 8716547, "deviceType": 0 });
    assert_eq!(device_source_numbers(&item, &extra), vec![8716547]);
}

/// `productId` / `hardwareVersion` 有时就是内部代号，归一化之后和目录别名
/// 完全相同。把它们喂进匹配器不是在猜，而是让本来就存在的等价关系生效。
#[test]
fn internal_codename_fields_can_still_match_a_catalog_alias() {
    let value = json!({
        "items": [{
            "deviceId": "0123456789abcdef",
            "additionalInfo": {
                "productId": "amazfit_t-rex_3",
                "productVersion": "1.2.3.4"
            }
        }]
    });
    let profile = parse_device_profile(&value);
    assert_eq!(
        profile.canonical_name.as_deref(),
        Some("Amazfit T-Rex 3 48mm")
    );
    assert_eq!(profile.match_status, DeviceMatchStatus::Alias);
}

#[test]
fn parse_device_profiles_reads_model_names_from_additional_info() {
    let value = json!({
        "items": [{
            "deviceId": "device-pro",
            "displayName": "我的 Pro 表",
            "additionalInfo": {
                "productName": "Amazfit T-Rex 3 Pro",
                "deviceName": "T-Rex 3 Pro 48mm",
                "model": "T-Rex 3 Pro"
            }
        }]
    });
    let profile = parse_device_profile(&value);
    assert_eq!(profile.name.as_deref(), Some("我的 Pro 表"));
    assert_eq!(
        profile.canonical_name.as_deref(),
        Some("Amazfit T-Rex 3 Pro 48mm/44mm")
    );
    assert_eq!(profile.match_status, DeviceMatchStatus::Alias);
}

#[test]
fn official_workout_device_items_resolve_to_the_catalog_model() {
    // `Database::official_workout_device_items` 的输出形状：只连官方授权的账号
    // 拿不到设备列表，设备条目是从运动列表的 source / deviceName 拼出来的。
    let value = json!([{
        "deviceSource": 10551555,
        "deviceName": "Amazfit T-Rex 3 Pro (48mm)"
    }]);
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 1);
    let profile = &profiles[0];
    assert_eq!(profile.name.as_deref(), Some("Amazfit T-Rex 3 Pro (48mm)"));
    assert_eq!(
        profile.canonical_name.as_deref(),
        Some("Amazfit T-Rex 3 Pro 48mm/44mm")
    );
    assert_eq!(profile.match_status, DeviceMatchStatus::Exact);
    // 没有 deviceId 时退回 deviceSource 当键，设置页那一行才点得进去、能改型号。
    assert_eq!(profile.device_id.as_deref(), Some("10551555"));

    // 目录里还没有的表也要出现在列表里（带着 Zepp 给的名字），用户才能点进去指认。
    let unknown = parse_device_profile(&json!([{
        "deviceSource": 99999999,
        "deviceName": "Amazfit Prototype"
    }]));
    assert_eq!(unknown.match_status, DeviceMatchStatus::Unknown);
    assert_eq!(unknown.name.as_deref(), Some("Amazfit Prototype"));
    assert_eq!(unknown.device_id.as_deref(), Some("99999999"));
}

#[test]
fn parse_device_profiles_reads_double_nested_bind_metadata() {
    let nested = serde_json::to_string(&json!({
        "bindDevice": serde_json::to_string(&json!({
            "productName": "Amazfit Balance 2",
            "productVersion": "6.2.208.7"
        })).unwrap()
    }))
    .unwrap();
    let value = json!({
        "items": [{
            "deviceId": "private-device-id",
            "displayName": "我的手表",
            "additionalInfo": nested
        }]
    });
    let profile = parse_device_profile(&value);
    assert_eq!(profile.catalog_id.as_deref(), Some("amazfit-balance-2"));
    assert_eq!(profile.canonical_name.as_deref(), Some("Amazfit Balance 2"));
    assert_eq!(profile.firmware.as_deref(), Some("6.2.208.7"));
}

/// 固件号不能当设备名。
///
/// 字段结构抄自反馈库报告 `404560ac`（Bip 6，v1.1.3）：它的
/// `nameFieldObjects` 是 **0**——那份设备列表里根本没有
/// `displayName` / `deviceName` / `nickname` / `name`，能当名字用的只剩
/// `additionalInfo.hardwareVersion`。这一幕的后果是两份独立报告：
/// 那位 Bip 6 用户的「Says 0.135.23.0」，和 Reddit u/Andrew-Scoggins
/// 侧栏里那三个叫 `0.91.20.5` / `0.91.17.5` 的幽灵数据来源。
#[test]
fn a_firmware_version_never_becomes_the_device_name() {
    let value = json!({
        "items": [{
            "deviceId": "private-device-id",
            "deviceSource": 10158337,
            "deviceType": 0,
            "firmwareVersion": "0.135.23.0",
            "additionalInfo": {
                "sn": "SN-BIP6",
                "hardwareVersion": "0.135.23.0",
                "productId": "0.135.23.0",
                "productVersion": "0.135.23.0"
            }
        }]
    });
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 1);
    let profile = &profiles[0];
    // 这一台的 deviceSource 在目录里，所以名字是真型号。
    // 重点是：无论如何都不会是那串版本号。
    assert_eq!(profile.catalog_id.as_deref(), Some("amazfit-bip-6"));
    assert_eq!(profile.canonical_name.as_deref(), Some("Amazfit Bip 6"));
    // 报文里没有名字字段，`name` 就空着；显示名由目录补上。
    // 旧行为里这两个字段拿到的都是 `"0.135.23.0"`。
    assert_eq!(profile.name, None);
    assert_eq!(profile.display_name.as_deref(), Some("Amazfit Bip 6"));
    // 固件号本身仍然要当固件号显示，目录匹配也仍然拿得到
    // deviceSource——拦的只是「拿它当名字」这一件事。
    assert_eq!(profile.firmware.as_deref(), Some("0.135.23.0"));
}

/// 目录认不出来的那一半：名字宁可空着，也不拿版本号凑数。
///
/// 前端（`useDevices.ts`）对 `name == None` 会如实显示「未识别设备」
/// 并给出手动指认入口；显示成「0.91.20.5」则既不是型号、也没有出口。
#[test]
fn an_unmatched_device_shows_no_name_rather_than_a_firmware_string() {
    let value = json!({
        "items": [{
            "deviceId": "MAC-UNKNOWN",
            "deviceSource": 999_999_999_i64,
            "additionalInfo": { "sn": "SN-UNKNOWN", "hardwareVersion": "0.91.20.5" }
        }]
    });
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 1);
    assert_eq!(profiles[0].name, None);
    assert_eq!(profiles[0].display_name, None);
    assert_eq!(profiles[0].firmware.as_deref(), Some("0.91.20.5"));
}

/// 同一台表的多次绑定合成一行，两台真的不同的表不能合。
#[test]
fn repeated_bindings_of_one_watch_collapse_but_distinct_watches_do_not() {
    let value = json!({
        "items": [
            { "deviceId": "MAC-ONE", "additionalInfo": { "sn": "SN-ONE", "hardwareVersion": "0.91.20.5" } },
            { "deviceId": "MAC-ONE", "additionalInfo": { "sn": "SN-ONE", "hardwareVersion": "0.91.20.5" } },
            { "deviceId": "MAC-TWO", "additionalInfo": { "sn": "SN-TWO", "hardwareVersion": "0.91.20.5" } }
        ]
    });
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 2);
    assert_eq!(profiles[0].device_id.as_deref(), Some("MAC-ONE"));
    assert_eq!(profiles[1].device_id.as_deref(), Some("MAC-TWO"));
    assert!(profiles.iter().all(|profile| profile.name.is_none()));
}

#[test]
fn parse_device_profiles_keeps_every_device() {
    let value = json!({
        "items": [
            {
                "deviceId": "MAC-ONE",
                "displayName": "Watch One",
                "additionalInfo": { "sn": "SN-ONE", "productVersion": "1.0.0" }
            },
            {
                "deviceId": "MAC-TWO",
                "displayName": "Watch Two",
                "additionalInfo": { "sn": "SN-TWO", "productVersion": "2.0.0" }
            }
        ]
    });
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 2);
    assert_eq!(profiles[0].serial.as_deref(), Some("SN-ONE"));
    assert_eq!(profiles[1].device_id.as_deref(), Some("MAC-TWO"));
    assert_ne!(profiles[0].device_id, profiles[1].device_id);
}

#[test]
fn catalog_matching_preserves_nickname_and_covers_real_devices() {
    let value = json!({
        "items": [
            {
                "deviceId": "A2323",
                "displayName": "我的户外表",
                "productName": "Amazfit T-Rex 3"
            },
            {
                "deviceId": "strap-1",
                "displayName": "训练带",
                "productName": "Helio Strap"
            },
            {
                "deviceId": "A2321",
                "displayName": "夜间戒指",
                "productName": "Amazfit Helio Ring"
            },
            {
                "deviceId": "unknown-1",
                "displayName": "未知设备"
            }
        ]
    });
    let profiles = parse_device_profiles(&value);
    assert_eq!(profiles.len(), 4);
    assert_eq!(profiles[0].name.as_deref(), Some("我的户外表"));
    assert_eq!(
        profiles[0].canonical_name.as_deref(),
        Some("Amazfit T-Rex 3 48mm")
    );
    assert_eq!(profiles[0].catalog_id.as_deref(), Some("amazfit-t-rex-3"));
    assert_eq!(profiles[0].match_status, DeviceMatchStatus::Exact);
    assert_eq!(
        profiles[1].catalog_id.as_deref(),
        Some("amazfit-helio-strap")
    );
    assert_eq!(profiles[1].match_status, DeviceMatchStatus::Alias);
    assert_eq!(
        profiles[2].catalog_id.as_deref(),
        Some("amazfit-helio-ring")
    );
    assert_eq!(profiles[2].match_status, DeviceMatchStatus::Exact);
    assert_eq!(profiles[3].match_status, DeviceMatchStatus::Unknown);
    assert!(profiles[3].catalog_id.is_none());
}

#[test]
fn indexed_identity_keeps_nickname_and_recovers_cached_catalog_fields() {
    let indexed = super::DeviceProfile {
        name: Some("我的户外表".into()),
        device_id: Some("A2323".into()),
        match_status: DeviceMatchStatus::Unknown,
        ..Default::default()
    };
    let cached = super::DeviceProfile {
        name: Some("我的户外表".into()),
        display_name: Some("我的户外表".into()),
        canonical_name: Some("Amazfit T-Rex 3 48mm".into()),
        catalog_id: Some("amazfit-t-rex-3".into()),
        kind: Some("watch".into()),
        image_key: Some("amazfit-t-rex-3".into()),
        match_status: DeviceMatchStatus::Exact,
        device_id: Some("A2323".into()),
        ..Default::default()
    };
    let merged = merge_cached_device_profile(indexed, cached);
    assert_eq!(merged.name.as_deref(), Some("我的户外表"));
    assert_eq!(
        merged.canonical_name.as_deref(),
        Some("Amazfit T-Rex 3 48mm")
    );
    assert_eq!(merged.catalog_id.as_deref(), Some("amazfit-t-rex-3"));
    assert_eq!(merged.match_status, DeviceMatchStatus::Exact);
}

#[test]
fn already_identified_devices_get_new_art_from_the_bundled_catalog() {
    for (catalog_id, name, image_key) in [
        ("zepp-e-square", "Zepp E (Square)", "zepp-e-square"),
        (
            "amazfit-balance-2",
            "Amazfit Balance 2 XT",
            "amazfit-balance-2-xt",
        ),
        (
            "amazfit-balance-2",
            "Amazfit Balance 2",
            "amazfit-balance-2",
        ),
    ] {
        let mut profile = DeviceProfile {
            name: Some("My watch".into()),
            canonical_name: Some(name.into()),
            catalog_id: Some(catalog_id.into()),
            match_status: DeviceMatchStatus::Exact,
            ..Default::default()
        };
        fill_cached_device_image(&mut profile);
        assert_eq!(profile.image_key.as_deref(), Some(image_key));
        assert_eq!(profile.catalog_id.as_deref(), Some(catalog_id));
        assert_eq!(profile.match_status, DeviceMatchStatus::Exact);
    }
}

#[test]
fn legacy_devices_json_is_read_with_new_defaults() {
    let suffix = zeppbridge_core::unique_suffix();
    let dir = std::env::temp_dir().join(format!("zeppbridge-device-cache-{suffix}"));
    fs::create_dir_all(&dir).unwrap();
    fs::write(
        dir.join("devices.json"),
        r#"[{"name":"Legacy T-Rex","device_id":"SN-LEGACY"}]"#,
    )
    .unwrap();
    let cache = read_device_profile_cache(&dir);
    assert_eq!(cache.profiles.len(), 1);
    assert_eq!(cache.profiles[0].name.as_deref(), Some("Legacy T-Rex"));
    assert_eq!(cache.profiles[0].match_status, DeviceMatchStatus::Unknown);
    assert!(cache.cached_at.is_some());
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn fused_and_unknown_profiles_never_claim_a_catalog_device() {
    let fused = super::DeviceProfile {
        name_code: Some("ui.device.fused".to_string()),
        match_status: DeviceMatchStatus::Unknown,
        ..Default::default()
    };
    assert!(fused.catalog_id.is_none());
    let unknown = unknown_device_profile("mystery");
    assert_eq!(unknown.match_status, DeviceMatchStatus::Unknown);
    assert!(unknown.catalog_id.is_none());
    // 英文用户在运动详情里看到过「设备未确定」：没有具体设备时只给码，不给中文名。
    assert_eq!(unknown.name, None);
    assert_eq!(unknown.display_name, None);
    assert_eq!(unknown.name_code.as_deref(), Some("ui.device.undetermined"));
}

#[test]
fn ai_handoff_redacts_nested_identifiers_and_precise_route_by_default() {
    let source = json!({
        "user": { "id": "user-secret", "name": "private" },
        "token": "token-secret",
        "user_identifier": "user-identifier-secret",
        "device_uuid": "device-uuid-secret",
        "email": "private@example.com",
        "uuid": "generic-uuid-secret",
        "lat_e7": 312000000,
        "lng_e7": 1215000000,
        "file_path": "C:\\Users\\private\\secret.json",
        "nested": [{
            "device_id": "device-secret",
            "serial_number": "serial-secret",
            "record_id": "record-secret",
            "workout_id": "workout-secret",
            "sleep_id": "sleep-secret",
            "gps_route": [{ "lat_e7": 312000000, "lng_e7": 1215000000 }],
            "route": [{ "latitude": 31.2, "longitude": 121.5 }],
            "value": 42
        }]
    });
    let (redacted, redactions) = redact_ai_export(source.clone(), false).unwrap();
    let value: serde_json::Value = serde_json::from_str(&redacted).unwrap();
    assert!(value.get("user").is_none());
    assert!(value.get("token").is_none());
    assert!(value.get("user_identifier").is_none());
    assert!(value.get("device_uuid").is_none());
    assert!(value.get("email").is_none());
    assert!(value.get("uuid").is_none());
    assert!(value.get("lat_e7").is_none());
    assert!(value.get("lng_e7").is_none());
    assert!(value.get("file_path").is_none());
    assert!(value["nested"][0].get("device_id").is_none());
    assert!(value["nested"][0].get("serial_number").is_none());
    assert!(value["nested"][0].get("record_id").is_none());
    assert!(value["nested"][0].get("workout_id").is_none());
    assert!(value["nested"][0].get("sleep_id").is_none());
    assert!(value["nested"][0].get("gps_route").is_none());
    assert!(value["nested"][0].get("route").is_none());
    assert!(!value.to_string().contains("secret"));
    assert!(redactions
        .iter()
        .any(|item| item == "authentication_fields"));
    assert!(redactions.iter().any(|item| item == "identity_fields"));
    assert!(redactions.iter().any(|item| item == "precise_route"));
    assert!(redactions.iter().any(|item| item == "local_paths"));
    assert!(!redacted.contains("C:\\Users\\private"));
}

#[test]
fn ai_handoff_precise_route_requires_explicit_opt_in_but_keeps_identifiers_removed() {
    let source = json!({
        "device_id": "device-secret",
        "route": [{ "latitude": 31.2, "longitude": 121.5 }],
        "coordinates": { "lat": 31.2, "lon": 121.5 }
    });
    let (redacted, redactions) = redact_ai_export(source.clone(), true).unwrap();
    let value: serde_json::Value = serde_json::from_str(&redacted).unwrap();
    assert!(value.get("device_id").is_none());
    assert!(value.get("route").is_some());
    assert!(value.get("coordinates").is_some());
    assert!(!redactions.iter().any(|item| item == "precise_route"));
    assert!(value.to_string().contains("31.2"));
}

#[test]
fn ai_handoff_clipboard_sanitizes_local_paths_without_touching_urls() {
    let source = json!({
        "note": "C:\\Users\\private\\data.json /tmp/private/data.json https://example.com/path"
    });
    let (redacted, redactions) = redact_ai_export(source.clone(), false).unwrap();
    assert!(!redacted.contains("C:\\Users\\private"));
    assert!(!redacted.contains("/tmp/private"));
    assert!(redacted.contains("https://example.com/path"));
    assert!(redactions.iter().any(|item| item == "local_paths"));
}

#[test]
fn ai_handoff_inline_limit_includes_exact_two_mib_boundary() {
    assert_eq!(
        ai_handoff_mode_for_bytes(AI_HANDOFF_INLINE_LIMIT_BYTES),
        "inline"
    );
    assert_eq!(
        ai_handoff_mode_for_bytes(AI_HANDOFF_INLINE_LIMIT_BYTES + 1),
        "attachment"
    );
}

#[test]
fn opener_allowlist_is_eight_ai_providers_the_repo_releases_and_the_map_credit() {
    let capability: serde_json::Value =
        serde_json::from_str(include_str!("../../../capabilities/default.json")).unwrap();
    let permissions = capability["permissions"].as_array().unwrap();
    let opener = permissions
        .iter()
        .find(|permission| permission["identifier"] == "opener:allow-open-url")
        .expect("opener allowlist");
    let urls = opener["allow"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["url"].as_str().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(
        urls,
        vec![
            "https://chatgpt.com/",
            "https://claude.ai/",
            "https://gemini.google.com/app",
            "https://www.kimi.com/",
            "https://www.doubao.com/chat/",
            "https://chat.deepseek.com/",
            "https://grok.com/",
            "https://chat.qwen.ai/",
            // 设置 →「反馈问题」卡里的「点个 Star」（FeedbackSection.vue）。
            "https://github.com/lingcang728/ZeppBridge",
            // Linux 设置页「下载新版本」（UpdateSection.vue）：Linux 不自己更新，要去发布页下载。
            "https://github.com/lingcang728/ZeppBridge/releases/latest",
            // 运动详情在线地图的署名链接（lib/mapTiles.ts）。
            "https://www.openstreetmap.org/copyright",
        ]
    );
    assert!(urls.iter().all(|url| url.starts_with("https://")));
}

#[test]
fn a_user_assignment_overrides_even_a_confident_auto_match() {
    // 这条用例来自一个真实的坏法：指认逻辑被包在
    // `if match_status == Unknown` 里，于是一台已经被目录别名匹配上的表，
    // 用户点了「不对，我来指认」之后型号根本不变——指认存进了库，界面上
    // 却永远是那个错的。自动识别会错，用户的话必须能盖过它。
    let target = crate::device_catalog::catalog_entries()
        .iter()
        .find(|entry| entry.image_key.is_some())
        .expect("随包目录里至少要有一款带图的设备");
    let target_id = target.catalog_id.clone();
    let target_name = target.canonical_name.clone();

    let mut profile = DeviceProfile {
        canonical_name: Some("被自动认错的型号".into()),
        match_status: DeviceMatchStatus::Alias,
        ..Default::default()
    };
    assert!(apply_user_assignment(&mut profile, &target_id));
    assert_eq!(
        profile.canonical_name.as_deref(),
        Some(target_name.as_str())
    );
    // 来源要如实标成「用户指认」，不能伪装成识别结果。
    assert_eq!(profile.match_status, DeviceMatchStatus::UserAssigned);

    // 目录里没有的 id 什么都不改，而不是把设备清空成未知。
    let mut untouched = DeviceProfile {
        canonical_name: Some("原样保留".into()),
        match_status: DeviceMatchStatus::Exact,
        ..Default::default()
    };
    assert!(!apply_user_assignment(&mut untouched, "no-such-catalog-id"));
    assert_eq!(untouched.canonical_name.as_deref(), Some("原样保留"));
    assert_eq!(untouched.match_status, DeviceMatchStatus::Exact);
}

#[test]
fn a_report_note_keeps_the_useful_sentence() {
    // 用户写这句话的目的就是让收报告的人知道这是哪一款表，
    // 脱敏不能把这句话本身也吃掉。
    let note = sanitize_diagnostic_note("我的表是 Balance 2，固件 3.5.1，但显示未识别").unwrap();
    assert!(note.contains("Balance 2"));
    assert!(note.contains("未识别"));
}

#[test]
fn a_report_note_drops_pasted_credentials_and_paths() {
    let note = sanitize_diagnostic_note(
            r"设备没识别 token=a1b2c3d4e5f6a7b8c9d0e1f2 邮箱 someone@example.com 日志在 C:\Users\me\zepp.db",
        )
        .unwrap();
    assert!(note.contains("设备没识别"));
    assert!(
        !note.contains("a1b2c3d4e5f6a7b8c9d0e1f2"),
        "长串标识必须被抹掉：{note}"
    );
    assert!(
        !note.contains("someone@example.com"),
        "邮箱必须被抹掉：{note}"
    );
    assert!(!note.contains("Users"), "本机路径必须被抹掉：{note}");
}

#[test]
fn a_report_note_is_capped_and_can_be_absent() {
    let long = "设".repeat(DIAGNOSTIC_NOTE_MAX_CHARS + 200);
    let note = sanitize_diagnostic_note(&long).unwrap();
    assert_eq!(note.chars().count(), DIAGNOSTIC_NOTE_MAX_CHARS);
    // 空白备注不该变成一个空字符串发出去。
    assert!(sanitize_diagnostic_note(
        "   
  "
    )
    .is_none());
}

/// issue #143：未知编号被改了类型，`unknown:46` 要能发出去；端点不认的形状只丢那一条。
#[test]
fn corrections_from_unknown_codes_are_sent_and_odd_shapes_are_dropped_alone() {
    let item = |interpreted: &str, corrected: &str| DiagnosticWorkoutCorrection {
        code: 46,
        interpreted: interpreted.into(),
        corrected: corrected.into(),
        records: 8,
    };
    let kept = report_safe_corrections(vec![
        item("unknown:46", "cross_country_skiing"),
        item("open_water_swimming", "trail_running"),
        item("Open Water", "run"),
        item("unknown:x", "run"),
        item("run", "unknown:46"),
    ]);
    let pairs: Vec<_> = kept
        .iter()
        .map(|c| (c.interpreted.as_str(), c.corrected.as_str()))
        .collect();
    assert_eq!(
        pairs,
        [
            ("unknown:46", "cross_country_skiing"),
            ("open_water_swimming", "trail_running")
        ]
    );
}

/// 3.1.1 反馈：对着 devices.json 以为「本地数据标志位算错了」。那两项是读列表时
/// 现算的，缓存里不写；读回来按默认值补上。
#[test]
fn the_device_cache_omits_fields_that_are_computed_on_read() {
    let suffix = zeppbridge_core::unique_suffix();
    let dir = std::env::temp_dir().join(format!("zeppbridge-device-cache-derived-{suffix}"));
    fs::create_dir_all(&dir).unwrap();
    let file = DeviceProfilesFile {
        version: 1,
        cached_at: chrono::Utc::now(),
        profiles: vec![super::DeviceProfile {
            name: Some("T-Rex".into()),
            device_id: Some("SN-1".into()),
            ..Default::default()
        }],
    };
    let encoded = encode_device_cache(&file).unwrap();
    let text = String::from_utf8(encoded.clone()).unwrap();
    assert!(!text.contains("has_local_data"), "{text}");
    assert!(!text.contains("last_data_at"), "{text}");
    fs::write(dir.join("devices.json"), encoded).unwrap();
    let cache = read_device_profile_cache(&dir);
    assert_eq!(cache.profiles.len(), 1);
    assert_eq!(cache.profiles[0].device_id.as_deref(), Some("SN-1"));
    assert!(!cache.profiles[0].has_local_data);
    let _ = fs::remove_dir_all(dir);
}

/// 设备名里只取产品那一段：Zepp 默认名是「账号昵称 + 的 + 产品名」，昵称绝不能发出去。
#[test]
fn only_the_product_part_of_a_device_name_is_kept() {
    for (name, expected) in [
        ("凌苍的T-Rex 3", Some("T-Rex 3")),
        ("Alex's  T-Rex 3 Pro", Some("T-Rex 3 Pro")),
        ("Alex\u{2019}s Active 2 (Round)", Some("Active 2 (Round)")),
        ("アレックスのBalance 2", Some("Balance 2")),
        ("凌苍的Future Watch 9", Some("Future Watch 9")),
        ("Amazfit Bip 6", Some("Amazfit Bip 6")),
        // 自己起的名字：没有「谁的」分隔，也不是品牌开头
        ("My private nickname", None),
        ("Bip 6", None),
        // 品牌开头但后面夹着人名
        ("Amazfit Alex", None),
        // 分隔后面是中文、人名或邮箱这类东西
        ("我的手表", None),
        ("我的 Pro 表", None),
        ("Mom's Alex", None),
        ("凌苍的alex@example.com", None),
        ("凌苍的0123456789abcdef01", None),
        ("", None),
    ] {
        assert_eq!(
            product_name_from_display_name(name).as_deref(),
            expected,
            "{name}"
        );
    }
}

/// 认不出的设备一台一组上报：编号、族码和产品名配在一起，昵称、序列号、MAC 都不带。
#[test]
fn unknown_devices_are_reported_as_pairs_without_the_owner_name() {
    let payload = json!({
        "items": [
            {
                "deviceId": "WATCH-PRIVATE-1",
                "deviceSource": 12340001,
                "deviceType": 0,
                "displayName": "凌苍的Future Watch 9",
                "macAddress": "AA:BB:CC:DD:EE:FF",
                "sn": "SERIAL-PRIVATE-998877"
            },
            {
                "deviceId": "BAND-PRIVATE-1",
                "deviceSource": 12340002,
                "deviceType": 7,
                "displayName": "我的耳机"
            },
            { "deviceId": "SCALE-PRIVATE-1", "deviceSource": 102, "deviceType": 1, "displayName": "凌苍的体脂秤" },
            { "deviceId": "KNOWN-1", "deviceSource": 8716547, "deviceType": 0, "displayName": "凌苍的T-Rex 3" }
        ]
    });
    let report = build_device_diagnostic(&payload);
    assert_eq!(report.unknown_device_count, 2);
    assert_eq!(
        report.unknown_devices,
        vec![
            DiagnosticUnknownDevice {
                device_source: Some(12340001),
                device_type: Some(0),
                product_name: Some("Future Watch 9".into()),
            },
            DiagnosticUnknownDevice {
                device_source: Some(12340002),
                device_type: Some(7),
                product_name: None,
            },
        ]
    );
    let encoded = serde_json::to_string(&report).unwrap();
    for private in [
        "凌苍",
        "我的耳机",
        "WATCH-PRIVATE-1",
        "AA:BB:CC:DD:EE:FF",
        "SERIAL-PRIVATE-998877",
        "T-Rex 3",
    ] {
        assert!(!encoded.contains(private), "诊断泄露了 {private}");
    }
    assert!(encoded.contains("\"unknownDevices\""));
    assert!(encoded.contains("\"productName\":\"Future Watch 9\""));

    // 没有认不出的设备时整段不出现，旧服务端照样收。
    let known = build_device_diagnostic(&json!({ "items": [
        { "deviceSource": 8716547, "deviceType": 0, "displayName": "凌苍的T-Rex 3" }
    ]}));
    assert!(!serde_json::to_string(&known)
        .unwrap()
        .contains("unknownDevices"));
}

/// #178：元数据接口给的名字补进认不出的当前设备；运动历史里出现、账户里已解绑、
/// 接口叫得出名字的旧设备单独成条；接口没回答的编号不凭空造设备。
#[test]
fn device_metadata_names_unknown_and_legacy_devices() {
    let mut items = vec![
        json!({"deviceSource": 11403520, "deviceType": 0, "deviceId": "TREX-DS"}),
        json!({"deviceSource": 8716544, "deviceType": 0, "deviceId": "TREX3"}),
    ];
    let legacy = vec![61, 8_716_544, 10_289_410, 555];
    let lookup = device_meta_lookup_codes(&items, &legacy);
    // 8716544 目录认得、也是当前设备，不问；其余都问。
    assert_eq!(lookup, vec![61, 555, 10_289_410]);

    let meta = json!([
        {"deviceSource": 11403520, "productNameEN": "Amazfit T-Rex Dual Solar", "model": "A2570", "deviceType": 0},
        {"deviceSource": 61, "productNameEN": "Zepp E", "productName": "Zepp E", "model": "A1957"},
        {"deviceSource": 10289410, "productNameEN": "", "productName": "Amazfit Helio Strap", "model": "A2445"},
        {"deviceSource": 212, "productNameEN": "Mi Smart Band 6", "model": ""}
    ]);
    let names = device_meta_names(&meta);
    assert_eq!(
        names.get(&10_289_410).unwrap().0.as_deref(),
        Some("Amazfit Helio Strap")
    );
    assert_eq!(names.get(&212).unwrap().1, None, "空型号不当 A 码");

    apply_device_meta(&mut items, &names);
    assert_eq!(items[0]["productName"], "Amazfit T-Rex Dual Solar");
    assert_eq!(items[0]["modelCode"], "A2570");
    assert!(items[1].get("productName").is_none());

    let legacy_items = legacy_device_items(&legacy, &items, &names);
    let codes = legacy_items
        .iter()
        .map(|item| item["deviceSource"].as_i64().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(codes, vec![61, 10_289_410]);
    let profiles = parse_device_profiles(&serde_json::Value::Array(legacy_items));
    assert_eq!(profiles[0].catalog_id.as_deref(), Some("zepp-e-square"));
    assert_eq!(
        profiles[1].catalog_id.as_deref(),
        Some("amazfit-helio-strap")
    );
}

#[test]
fn csv_export_needs_an_absolute_csv_file() {
    let dir = std::env::temp_dir();
    assert!(validate_csv_path(dir.join("zb.csv").to_str().unwrap()).is_ok());
    assert!(validate_csv_path(dir.join("zb.CSV").to_str().unwrap()).is_ok());
    assert!(validate_csv_path(dir.join("zb.json").to_str().unwrap()).is_err());
    assert!(validate_csv_path("zb.csv").is_err());
    assert!(validate_csv_path("   ").is_err());
    assert!(validate_csv_path(dir.to_str().unwrap()).is_err());
}

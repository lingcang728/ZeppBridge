//! `zones`：没有桌面应用的机器上也能选心率区间模型，`analyze zones` 随即有数。
//! 数据都是虚构的：一次 30 分钟的跑步，最高心率 180，三个逐点心率。

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};

use chrono::{Duration, Local, TimeZone, Utc};
use serde_json::{json, Value};
use zeppbridge_core::decoder::workout_detail::WorkoutSample;
use zeppbridge_core::decoder::DecodedWorkout;
use zeppbridge_core::models::Workout;
use zeppbridge_core::storage::Database;

struct Fixture(PathBuf);

impl Fixture {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "zeppbridge-zones-{}-{}",
            std::process::id(),
            zeppbridge_core::unique_suffix()
        ));
        fs::create_dir(&dir).unwrap();
        let db = Database::open_migrated(&dir.join("zepp.db")).unwrap();
        // 一周前的上午：在 `zones` 默认的 84 天窗口里。
        let day = Local::now().date_naive() - Duration::days(7);
        let start = Local
            .from_local_datetime(&day.and_hms_opt(8, 0, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc);
        let end = start + Duration::minutes(30);
        let workout: Workout = serde_json::from_value(json!({
            "workout_id": "run-a",
            "workout_type": "outdoor_running",
            "normalized_type": "outdoor_running",
            "type_source": "string_field",
            "effective_type": "outdoor_running",
            "start_time": start,
            "end_time": end,
            "max_hr": 180,
            "source_scope": "device",
        }))
        .unwrap();
        db.insert_workout(&workout).unwrap();
        let mut decoded = DecodedWorkout {
            start_time: start,
            end_time: end,
            ..Default::default()
        };
        for (second, heart_rate) in [(0, 120), (60, 140), (120, 160)] {
            decoded.samples.push(
                serde_json::from_value::<WorkoutSample>(json!({
                    "timestamp": start + Duration::seconds(second),
                    "heart_rate": heart_rate
                }))
                .unwrap(),
            );
        }
        db.replace_workout_series("run-a", &decoded).unwrap();
        Self(dir)
    }

    fn run(&self, args: &[&str]) -> (Output, Value) {
        let output = Command::new(env!("CARGO_BIN_EXE_zeppbridge-cli"))
            .args(args)
            .env("ZEPPBRIDGE_DATA_DIR", &self.0)
            .output()
            .unwrap();
        let value = serde_json::from_slice(&output.stdout).unwrap_or(Value::Null);
        (output, value)
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn model<'a>(value: &'a Value, id: &str) -> &'a Value {
    value["models"]
        .as_array()
        .unwrap()
        .iter()
        .find(|model| model["id"] == id)
        .unwrap()
}

#[test]
fn zones_shows_the_models_and_bases_and_nothing_chosen() {
    let fixture = Fixture::new();
    let (output, value) = fixture.run(&["zones", "--json"]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(value["ok"], true);
    assert_eq!(value["preference"]["model"], Value::Null);
    assert_eq!(value["report"], Value::Null);
    assert_eq!(model(&value, "max_hr")["available"], true);
    assert_eq!(model(&value, "lactate_threshold")["available"], false);
    let observed = value["bases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|basis| basis["id"] == "observed_max")
        .unwrap();
    assert_eq!(observed["kind"], "max_hr");
    assert_eq!(observed["value"], 180.0);
}

#[test]
fn a_model_chosen_with_zones_makes_analyze_zones_count() {
    let fixture = Fixture::new();
    let (_, before) = fixture.run(&["analyze", "zones", "--json"]);
    assert_eq!(before["reason"], "zone_model_not_chosen");

    let (output, value) = fixture.run(&[
        "zones",
        "--set",
        "max_hr",
        "--max-basis",
        "observed_max",
        "--json",
    ]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(value["preference"]["model"], "max_hr");
    assert_eq!(value["preference"]["maxBasis"], "observed_max");
    assert_eq!(value["report"]["zones"].as_array().unwrap().len(), 5);

    let (_, after) = fixture.run(&["analyze", "zones", "--json"]);
    assert_eq!(after["model"], "max_hr", "{after}");
    assert_ne!(after["reason"], "zone_model_not_chosen");

    let (output, cleared) = fixture.run(&["zones", "--clear", "--json"]);
    assert!(output.status.success(), "{output:?}");
    assert_eq!(cleared["preference"]["model"], Value::Null);
    let (_, again) = fixture.run(&["analyze", "zones", "--json"]);
    assert_eq!(again["reason"], "zone_model_not_chosen");
}

#[test]
fn a_choice_the_library_cannot_compute_is_refused_and_nothing_is_written() {
    let fixture = Fixture::new();
    for wrong in [
        &[
            "zones",
            "--set",
            "lactate_threshold",
            "--threshold-basis",
            "lactate_threshold",
            "--json",
        ][..],
        &[
            "zones",
            "--set",
            "max_hr",
            "--max-basis",
            "device_max",
            "--json",
        ],
        &["zones", "--set", "max_hr", "--json"],
        &[
            "zones",
            "--set",
            "hr_reserve",
            "--max-basis",
            "observed_max",
            "--json",
        ],
    ] {
        let (output, value) = fixture.run(wrong);
        assert_eq!(output.status.code(), Some(2), "{wrong:?}: {value}");
        assert_eq!(value["ok"], false, "{wrong:?}");
    }
    let (_, value) = fixture.run(&["zones", "--json"]);
    assert_eq!(value["preference"]["model"], Value::Null);
}

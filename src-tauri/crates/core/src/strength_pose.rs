//! 力量动作配哪张剪影、标什么器械。
//!
//! 剪影只有三十几张（`src/lib/strength/poses.ts`），动作有一千多个，所以按名字归类：
//! 规则在 `strength_pose/rules.txt`，中文名（训记）和英文键 / 英文名（Zepp）共用一份，第一条对上的算数。
//! 认不出就返回 `None`，界面改画主练部位，不随便配一张。
//!
//! 仓库里自带的两份动作目录逐条过测试：Zepp 的静态编号表和训记的 `muscles.txt`。加了新动作而没归类，
//! 测试就失败。Zepp 会联网更新的那份更长的目录不在仓库里，靠同一套规则尽力认。

use serde::Serialize;
use std::sync::LazyLock;

/// 目录里有、但不是一个动作的编号：0 自由训练、108 组间走动恢复。
pub const NOT_AN_EXERCISE: [i32; 2] = [0, 108];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Equipment {
    Bodyweight,
    Dumbbell,
    Barbell,
    Kettlebell,
    Band,
    Cable,
    Smith,
    Machine,
    Rings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ExerciseLook {
    /// 剪影名，对应前端的 `PoseId`。
    pub pose: Option<&'static str>,
    pub equipment: Option<Equipment>,
    /// 上斜 / 下斜：剪影转几度，顺时针为正（躺姿的头都在左边，转正就是头高）。
    pub tilt: i8,
    /// 按秒记而不是按次记（平板支撑、静蹲一类）。
    pub timed: bool,
}

struct Rule {
    pose: &'static str,
    all: Vec<&'static str>,
    none: Vec<&'static str>,
}

impl Rule {
    fn matches(&self, name: &str) -> bool {
        self.all.iter().all(|word| name.contains(word))
            && !self.none.iter().any(|word| name.contains(word))
    }
}

static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    let mut rules = Vec::new();
    for line in include_str!("strength_pose/rules.txt").lines() {
        if line.starts_with('#') {
            continue;
        }
        let mut words = line.split_whitespace();
        let Some(pose) = words.next() else {
            continue;
        };
        rules.extend(words.map(|pattern| {
            let mut parts = pattern.split('-');
            Rule {
                pose,
                all: parts.next().unwrap_or_default().split('+').collect(),
                none: parts.collect(),
            }
        }));
    }
    rules
});

/// 只留文字和数字，转小写：`Push-Up`、`push_up`、`push up` 是一回事。
fn normalized(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn has(name: &str, words: &[&str]) -> bool {
    words.iter().any(|word| name.contains(word))
}

fn equipment_of(name: &str, pose: Option<&str>) -> Option<Equipment> {
    // 先认说得最细的：「史密斯机」也含「机」，「壶铃」「弹力带」之类互不包含。
    const WORDS: [(Equipment, &[&str]); 8] = [
        (Equipment::Smith, &["史密斯", "smith"]),
        (
            Equipment::Rings,
            &["吊环", "悬带", "悬挂带", "trx", "suspension"],
        ),
        (
            Equipment::Band,
            &[
                "弹力带",
                "弹力绳",
                "elasticband",
                "resistanceband",
                "banded",
            ],
        ),
        (
            Equipment::Kettlebell,
            &["壶铃", "kettlebell", "酒杯", "goblet"],
        ),
        (Equipment::Dumbbell, &["哑铃", "dumbbell", "hammercurl"]),
        (
            Equipment::Barbell,
            &[
                "杠铃",
                "曲杆",
                "ez",
                "六角杠",
                "地雷杆",
                "t杆",
                "tbar",
                "barbell",
                "landmine",
                "pendlay",
                "潘德雷",
            ],
        ),
        (
            Equipment::Cable,
            &[
                "绳索",
                "龙门架",
                "下拉",
                "下压",
                "面拉",
                "cable",
                "rope",
                "pulldown",
                "pushdown",
            ],
        ),
        (
            Equipment::Machine,
            &[
                "器械",
                "悍马",
                "蝴蝶机",
                "哈克",
                "倒蹬",
                "腿举",
                "腰带机",
                "挂片",
                "杠杆",
                "machine",
                "leverage",
                "pecdeck",
                "legpress",
            ],
        ),
    ];
    // 「战绳」「负重引体」不是绳索机，也不是徒手。
    if has(name, &["战绳", "battlerope", "ropeclimb"]) {
        return None;
    }
    if let Some((equipment, _)) = WORDS.iter().find(|(_, words)| has(name, words)) {
        return Some(*equipment);
    }
    if has(name, &["负重", "weighted"]) {
        return None;
    }
    let own_weight = has(name, &["自重", "徒手", "bodyweight"])
        || matches!(
            pose,
            Some("push-up" | "pull-up" | "dip" | "plank" | "crunch" | "leg-raise" | "burpee")
        );
    own_weight.then_some(Equipment::Bodyweight)
}

/// 按动作名归类。名字可以是英文键、英文名或中文名。
pub fn exercise_look(name: &str) -> ExerciseLook {
    let name = normalized(name);
    let pose = RULES
        .iter()
        .find(|rule| rule.matches(&name))
        .map(|rule| rule.pose);
    let tilt = match pose {
        Some("bench-press" | "chest-fly" | "push-up") => {
            if has(&name, &["上斜", "incline"]) {
                20
            } else if has(&name, &["下斜", "decline"]) {
                -14
            } else {
                0
            }
        }
        _ => 0,
    };
    let moving = has(
        &name,
        &[
            "健腹轮",
            "腹肌轮",
            "滚轮",
            "abwheel",
            "鸟狗",
            "birddog",
            "登山",
            "climber",
            "俯卧撑",
            "pushup",
        ],
    );
    let timed = (pose == Some("plank") && !moving)
        || has(
            &name,
            &[
                "静蹲",
                "保持",
                "静态",
                "计时",
                "等长",
                "农夫行走",
                "战绳",
                "wallsit",
                "hold",
                "static",
                "battlerope",
                "farmerswalk",
            ],
        ) && !has(&name, &["threshold", "lunge"]);
    ExerciseLook {
        pose,
        equipment: equipment_of(&name, pose),
        tilt,
        timed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decoder::strength::STRENGTH_ACTION_CATALOG;

    /// 仓库自带的两份目录，每个动作都要落到一张剪影上。
    #[test]
    fn every_catalogued_exercise_has_a_pose() {
        let mut missing: Vec<String> = STRENGTH_ACTION_CATALOG
            .iter()
            .filter(|(code, _, _)| !NOT_AN_EXERCISE.contains(code))
            .filter(|(_, key, _)| exercise_look(key).pose.is_none())
            .map(|(code, key, _)| format!("{code} {key}"))
            .collect();
        missing.extend(
            include_str!("import/xunji/muscles.txt")
                .lines()
                .flat_map(|line| line.split_whitespace().skip(1))
                .filter(|name| exercise_look(name).pose.is_none())
                .map(str::to_string),
        );
        assert!(
            missing.is_empty(),
            "这些动作还没归到剪影，去 strength_pose/rules.txt 补：{missing:?}"
        );
    }

    /// 规则里写的剪影名前端都得有，不然画出来是空的；画好的剪影也都得有动作用到。
    #[test]
    fn poses_match_the_drawn_silhouettes() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../src/lib/strength/poses.ts");
        let source = std::fs::read_to_string(&path).expect("poses.ts");
        let drawn: std::collections::BTreeSet<&str> = source
            .lines()
            .filter_map(|line| line.strip_prefix("  '")?.split_once("': '"))
            .map(|(id, _)| id)
            .collect();
        let used: std::collections::BTreeSet<&str> = RULES.iter().map(|rule| rule.pose).collect();
        assert_eq!(drawn, used);
    }

    #[test]
    fn variants_land_on_the_right_silhouette() {
        for (name, pose) in [
            ("bench_press", "bench-press"),
            ("上斜哑铃卧推", "bench-press"),
            ("窄距俯卧撑", "push-up"),
            ("史密斯机保加利亚蹲", "lunge"),
            ("腿弯举", "leg-machine"),
            ("哑铃弯举", "biceps-curl"),
            ("负重颈弯举", "shrug"),
            ("反向卷腹", "crunch"),
            ("绳索直臂下压", "straight-arm-pulldown"),
            ("俯身侧平举", "rear-fly"),
            ("平板支撑侧平举", "lateral-raise"),
            ("Kneeling Push-Up", "push-up"),
            ("Barbell Romanian Deadlift", "deadlift"),
        ] {
            assert_eq!(exercise_look(name).pose, Some(pose), "{name}");
        }
        assert_eq!(exercise_look("某个没见过的动作").pose, None);
    }

    #[test]
    fn equipment_tilt_and_timing() {
        let incline = exercise_look("上斜哑铃卧推");
        assert_eq!(incline.equipment, Some(Equipment::Dumbbell));
        assert_eq!(incline.tilt, 20);
        assert!(!incline.timed);
        assert!(exercise_look("smith_machine_decline_bench_press").tilt < 0);
        assert_eq!(
            exercise_look("史密斯机卧推").equipment,
            Some(Equipment::Smith)
        );
        assert_eq!(
            exercise_look("俯卧撑").equipment,
            Some(Equipment::Bodyweight)
        );
        // 没说器械就不标，不猜。
        assert_eq!(exercise_look("卧推").equipment, None);
        assert_eq!(exercise_look("引体向上负重").equipment, None);
        assert!(exercise_look("plank").timed);
        assert!(exercise_look("靠墙静蹲").timed);
        assert!(!exercise_look("健腹轮").timed);
    }
}

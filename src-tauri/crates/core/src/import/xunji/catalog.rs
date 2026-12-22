//! 训记公开名称表 https://github.com/Foveluy/Xunji-movements 只给名称。
//! muscles.txt 是本地按动作变式标注的九类肌群（首项主练，其余辅助），包括常用别名。
//! 只忽略排版差异。器械、握法、坡度、辅助和负重都可能改变动作，不做包含匹配。
//! 名字或肌群相同也不替换原编号，跨来源的训练纪录只能由本地归并合在一起。

use crate::decoder::strength::resolve_strength_action;
use crate::models::StrengthSetRow;
use std::collections::HashMap;
use std::sync::LazyLock;

static MUSCLES: LazyLock<HashMap<&str, &str>> = LazyLock::new(|| {
    let mut index = HashMap::new();
    for line in include_str!("muscles.txt").lines() {
        let mut words = line.split_whitespace();
        if let Some(groups) = words.next() {
            index.extend(words.map(|name| (name, groups)));
        }
    }
    index
});

fn normalized(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_whitespace() && !matches!(c, '-' | '_' | '(' | ')' | '（' | '）'))
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

// 只有能确认变式的动作才复用 Zepp 标准键。例如「锤式弯举」不能套用
// hammer_curl_to_press，「坐姿划船」没有说是绳索，不能指定 seated_cable_row。
fn standard_code(name: &str) -> Option<i32> {
    Some(match name {
        "自重深蹲" | "徒手深蹲" => 1,
        "杠铃深蹲" => 3,
        "三头下压" | "肱三头肌下压" => 4,
        "卧推" | "杠铃卧推" | "平板杠铃卧推" | "杠铃平板卧推" => 6,
        "哑铃飞鸟" | "平躺哑铃飞鸟" | "平板哑铃飞鸟" => 9,
        "侧平举" => 14,
        "俯身哑铃划船" => 17,
        "杠铃俯身划船" | "俯身杠铃划船" => 18,
        "仰卧哑铃臂屈伸" => 21,
        "史密斯机深蹲" | "史密斯深蹲" => 26,
        "哑铃卧推" | "平躺哑铃卧推" | "哑铃平板卧推" => 30,
        "史密斯机卧推" | "史密斯卧推" => 32,
        "上斜哑铃飞鸟" | "哑铃上斜飞鸟" => 34,
        "vbar绳索下压" => 37,
        "弹力带侧平举" => 39,
        "哑铃侧平举" => 40,
        "哑铃前平举" => 41,
        "高位下拉" => 60,
        "硬拉" | "传统硬拉" => 61,
        "俯卧撑" => 62,
        "引体向上" => 64,
        "二头弯举" => 65,
        "坐姿绳索划船" | "绳索坐姿划船" => 66,
        "直立划船" => 67,
        "直臂下拉" | "直臂下压" => 68,
        "俄罗斯转体" => 69,
        "杠铃硬拉" | "杠铃传统硬拉" => 70,
        "哑铃直立划船" => 73,
        "颈后下拉" => 74,
        "反手引体向上" | "反握引体向上" => 75,
        "哑铃弯举" | "哑铃二头弯举" => 76,
        "t杆划船" => 77,
        "壶铃硬拉" => 78,
        "跪姿俯卧撑" => 79,
        "器械坐姿划船" => 85,
        "杠铃弯举" | "杠铃二头弯举" => 90,
        "俯身侧平举" => 95,
        "前平举" => 96,
        "平板支撑" | "平板支撑计时" => 97,
        "杠铃臀冲" | "杠铃臀推" => 98,
        "站姿提踵" => 100,
        "杠铃耸肩" => 101,
        "哑铃耸肩" => 102,
        "战绳" => 106,
        "壶铃甩" | "壶铃摆动" => 107,
        "上斜哑铃卧推" | "哑铃上斜卧推" => 109,
        "上斜杠铃卧推" | "杠铃上斜卧推" => 110,
        "下斜哑铃卧推" | "哑铃下斜卧推" => 111,
        "下斜杠铃卧推" | "杠铃下斜卧推" => 112,
        "蝴蝶机飞鸟" | "蝴蝶机夹胸" => 113,
        "蝴蝶机反向飞鸟" => 114,
        "trx三头臂屈伸" => 115,
        "trx后束飞鸟" => 116,
        "上斜绳索夹胸" => 118,
        "绳索十字夹胸" => 121,
        "绳索卷腹" | "绳索跪姿卷腹" => 123,
        "上斜史密斯机卧推" | "史密斯上斜卧推" => 124,
        "下斜史密斯机卧推" | "史密斯下斜卧推" => 125,
        "器械推胸" | "器械坐姿推胸" => 126,
        "上斜悍马机推胸" => 127,
        "下斜悍马机推胸" => 128,
        "悍马机推胸" => 129,
        "器械推肩" => 130,
        _ => return None,
    })
}

pub(crate) fn enrich(set: &mut StrengthSetRow) {
    if set.action_code >= -1 {
        return;
    }
    let Some(name) = set.exercise_name.as_deref() else {
        return;
    };
    let key = normalized(name);
    let Some(groups) = MUSCLES.get(key.as_str()) else {
        return;
    };
    let mut muscles = groups.split('+');
    set.muscle_group = muscles.next().map(str::to_owned);
    set.secondary_muscle_groups = muscles.map(str::to_owned).collect();
    set.exercise_key = standard_code(&key)
        .and_then(|code| resolve_strength_action(code).0)
        .map(str::to_owned);
}

/// 动作表里 Zepp 没有对应编号的动作：（名字, 主练, 辅助）。
pub(crate) fn own_exercises(
) -> impl Iterator<Item = (&'static str, &'static str, Vec<&'static str>)> {
    include_str!("muscles.txt").lines().flat_map(|line| {
        let mut words = line.split_whitespace();
        let mut groups = words.next().unwrap_or_default().split('+');
        let primary = groups.next().unwrap_or_default();
        let secondary: Vec<&'static str> = groups.collect();
        words
            .filter(|name| standard_code(name).is_none())
            .map(move |name| (name, primary, secondary.clone()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decoder::strength::STRENGTH_MUSCLE_GROUPS;
    use std::collections::HashSet;

    #[test]
    fn names_are_unambiguous_and_standard_keys_agree_with_primary_groups() {
        let mut seen = HashSet::new();
        for line in include_str!("muscles.txt").lines() {
            let mut row = line.split_whitespace();
            let groups: Vec<_> = row.next().unwrap().split('+').collect();
            assert!(groups.iter().all(|g| STRENGTH_MUSCLE_GROUPS.contains(g)));
            assert_eq!(groups.iter().collect::<HashSet<_>>().len(), groups.len());
            for name in row {
                assert_eq!(name, normalized(name));
                assert!(seen.insert(name), "{name}");
                if let Some(code) = standard_code(name) {
                    let (key, primary) = resolve_strength_action(code);
                    assert!(key.is_some(), "{name}");
                    assert_eq!(primary, Some(groups[0]), "{name}");
                }
            }
        }
    }
}

//! 同一晚睡眠的旧版：重叠判断、留存、换回、重放和静息心率。夹具是合成数据，两个通道各走一遍。

use super::official::{band_sleep_raw, official_sleep_item, shown_ids};
use super::*;
use crate::official::fetch::{split_records, OfficialKind};
use crate::storage::sleep_versions::{same_sleep, same_sleep_sql};

const DATE: &str = "2026-09-22";
/// `DATE` 前一天的零点。睡眠按电脑所在时区的日期归日，夹具也用当地零点，换个时区跑结果一样。
fn eve_midnight() -> i64 {
    NaiveDate::from_ymd_opt(2026, 9, 21)
        .and_then(|day| day.and_hms_opt(0, 0, 0))
        .and_then(|midnight| midnight.and_local_timezone(Local).earliest())
        .unwrap()
        .timestamp()
}
/// 当天（当地时间）零点起的分钟数。
fn at(minutes: i64) -> i64 {
    eve_midnight() + (1440 + minutes) * 60
}

#[derive(Clone, Copy, Debug)]
enum Channel {
    Band,
    Official,
}
const CHANNELS: [Channel; 2] = [Channel::Band, Channel::Official];

impl Channel {
    fn id(self, start: i64, end: i64) -> String {
        match self {
            Self::Band => format!("band:DEV-BAND:{start}:{end}"),
            Self::Official => format!("official:{start}"),
        }
    }

    fn sync(self, db: &Database, start: i64, end: i64, score: i64) {
        let raws = match self {
            Self::Band => vec![band_sleep_raw(
                "band_data:detail:2026-09-19:2026-09-22",
                DATE,
                start,
                end,
                score,
                100,
            )],
            Self::Official => split_records(
                OfficialKind::Sleep,
                vec![official_sleep_item(
                    DATE,
                    start,
                    end,
                    score,
                    (start - eve_midnight()) / 60,
                    (end - eve_midnight()) / 60 - 1,
                )],
                "Asia/Shanghai",
            ),
        };
        for raw in raws {
            db.persist_fetched_record(&raw).unwrap();
        }
    }
}

fn spans(db: &Database) -> Vec<(i64, i64)> {
    shown_ids(db)
        .iter()
        .map(|id| {
            let session = db.get_sleep_detail(id).unwrap().unwrap();
            (session.start_time.timestamp(), session.end_time.timestamp())
        })
        .collect()
}

fn resting(db: &Database) -> Vec<f64> {
    db.conn
        .prepare("SELECT value FROM daily_metrics WHERE metric = 'resting_hr'")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<std::result::Result<_, _>>()
        .unwrap()
}

#[test]
fn the_rust_and_sql_rules_agree_on_what_is_the_same_sleep() {
    let db = Database::in_memory().unwrap();
    let time = |minutes: i64| DateTime::from_timestamp(at(minutes), 0).unwrap();
    let night = (time(0), time(420));
    for (other, expected) in [
        ((390, 660), false), // 只擦到半小时
        ((420, 600), false), // 首尾相接
        ((500, 700), false), // 不重叠
        ((0, 780), true),    // 拉长
        ((360, 420), true),  // 被截短
        ((330, 510), true),  // 刚好是较短那段的一半
        ((331, 511), false), // 差一分钟不到一半
        ((15, 420), true),
    ] {
        let other = (time(other.0), time(other.1));
        assert_eq!(same_sleep(night, other), expected, "{other:?}");
        let sql: bool = db
            .conn
            .query_row(
                &format!("SELECT {}", same_sleep_sql("?1", "?2", "?3", "?4")),
                params![
                    night.0.to_rfc3339(),
                    night.1.to_rfc3339(),
                    other.0.to_rfc3339(),
                    other.1.to_rfc3339()
                ],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(sql, expected, "SQL: {other:?}");
    }
}

/// 7 点醒，白天又被记成 6:30 到 11:00 睡了一觉：夜里那段不能被顶掉，也还是主睡眠。
#[test]
fn a_misread_nap_that_touches_the_night_leaves_the_night_alone() {
    for channel in CHANNELS {
        let db = Database::in_memory().unwrap();
        channel.sync(&db, at(0), at(420), 83);
        channel.sync(&db, at(390), at(660), 44);
        let both = vec![(at(0), at(420)), (at(390), at(660))];
        assert_eq!(spans(&db), both, "{channel:?}");
        let night = channel.id(at(0), at(420));
        assert_eq!(db.latest_main_sleep().unwrap().unwrap().sleep_id, night);
        assert_eq!(db.sleep_versions(&night).unwrap(), vec![]);
        db.reprocess_raw_records().unwrap();
        assert_eq!(spans(&db), both, "{channel:?} 重放之后");
    }
}

/// 整晚被拉长到下午：默认用云端的，旧版留着；换回之后同步、重放都不再改它；再换回最新版也行。
#[test]
fn a_stretched_night_can_be_put_back_and_stays_put() {
    for channel in CHANNELS {
        let db = Database::in_memory().unwrap();
        let (night, stretched) = ((at(0), at(420)), (at(0), at(780)));
        channel.sync(&db, night.0, night.1, 83);
        channel.sync(&db, stretched.0, stretched.1, 51);
        assert_eq!(spans(&db), vec![stretched], "{channel:?}");

        let kept = db
            .sleep_versions(&channel.id(stretched.0, stretched.1))
            .unwrap();
        assert_eq!(kept.len(), 1, "{channel:?}");
        assert_eq!((kept[0].score, kept[0].latest), (Some(83), false));

        let back = db.choose_sleep_version(kept[0].id).unwrap().unwrap();
        assert_eq!(back, channel.id(night.0, night.1));
        assert_eq!(spans(&db), vec![night], "{channel:?} 换回");
        let detail = db.get_sleep_detail(&back).unwrap().unwrap();
        assert_eq!(detail.score, Some(83));
        assert!(!detail.stages.is_empty(), "{channel:?} 阶段片一起回来");

        // 云端又把它拉长了一点，再整库重放一遍。
        let longer = (at(0), at(800));
        channel.sync(&db, longer.0, longer.1, 50);
        assert_eq!(spans(&db), vec![night], "{channel:?} 再同步");
        db.reprocess_raw_records().unwrap();
        assert_eq!(spans(&db), vec![night], "{channel:?} 重放");

        let others = db.sleep_versions(&back).unwrap();
        let latest: Vec<_> = others.iter().filter(|version| version.latest).collect();
        assert_eq!(latest.len(), 1, "{channel:?}");
        assert_eq!(latest[0].score, Some(50));
        db.choose_sleep_version(latest[0].id).unwrap().unwrap();
        assert_eq!(spans(&db), vec![longer], "{channel:?} 换回最新");
        // 不再锁着：云端的下一次修订照常生效。
        channel.sync(&db, at(0), at(430), 82);
        assert_eq!(spans(&db), vec![(at(0), at(430))], "{channel:?} 解锁");
        db.reprocess_raw_records().unwrap();
        assert_eq!(spans(&db), vec![(at(0), at(430))], "{channel:?} 解锁后重放");
    }
}

/// 云端自己改回了用户选的那一版：锁跟着解开，之后的修订照常生效。
#[test]
fn the_lock_ends_once_the_cloud_agrees() {
    for channel in CHANNELS {
        let db = Database::in_memory().unwrap();
        channel.sync(&db, at(0), at(420), 83);
        channel.sync(&db, at(0), at(780), 51);
        let current = shown_ids(&db).remove(0);
        let kept = db.sleep_versions(&current).unwrap().remove(0);
        db.choose_sleep_version(kept.id).unwrap();
        channel.sync(&db, at(0), at(420), 84);
        channel.sync(&db, at(10), at(420), 85);
        assert_eq!(spans(&db), vec![(at(10), at(420))], "{channel:?}");
    }
}

/// 小修正不留旧版；睡到一半同步到的那段也不留。
#[test]
fn small_edits_and_half_slept_nights_keep_no_version() {
    for channel in CHANNELS {
        let db = Database::in_memory().unwrap();
        channel.sync(&db, at(0), at(420), 83);
        channel.sync(&db, at(15), at(420), 84);
        assert_eq!(spans(&db), vec![(at(15), at(420))], "{channel:?}");
        let id = shown_ids(&db).remove(0);
        assert_eq!(db.sleep_versions(&id).unwrap(), vec![], "{channel:?}");

        let db = Database::in_memory().unwrap();
        let now = Utc::now().timestamp() / 60 * 60;
        channel.sync(&db, now - 180 * 60, now - 10 * 60, 40);
        channel.sync(&db, now - 180 * 60, now + 90 * 60, 70);
        let id = shown_ids(&db).remove(0);
        assert_eq!(db.sleep_versions(&id).unwrap(), vec![], "{channel:?}");
    }
}

/// 旧通道的静息心率跟着当天用的那一段走：换版本、隐藏更长的误判段都会重定。
#[test]
fn resting_heart_rate_follows_the_sleep_in_use() {
    let db = Database::in_memory().unwrap();
    // 夹具里静息心率 = 130 − 评分。
    Channel::Band.sync(&db, at(0), at(420), 83);
    Channel::Band.sync(&db, at(0), at(780), 51);
    assert_eq!(resting(&db), vec![79.0]);
    let current = shown_ids(&db).remove(0);
    let kept = db.sleep_versions(&current).unwrap().remove(0);
    db.choose_sleep_version(kept.id).unwrap();
    assert_eq!(resting(&db), vec![47.0], "换回夜里那版");
    db.reprocess_raw_records().unwrap();
    assert_eq!(resting(&db), vec![47.0], "重放之后");

    // 不重叠、但比夜里更长的误判段。
    let db = Database::in_memory().unwrap();
    Channel::Band.sync(&db, at(0), at(300), 83);
    Channel::Band.sync(&db, at(400), at(800), 51);
    assert_eq!(resting(&db), vec![79.0]);
    let misread = Channel::Band.id(at(400), at(800));
    db.set_sleep_hidden(&misread, None, true).unwrap();
    assert_eq!(resting(&db), vec![47.0], "隐藏误判段");
    db.reprocess_raw_records().unwrap();
    assert_eq!(resting(&db), vec![47.0], "隐藏之后重放");
    db.set_sleep_hidden(&misread, None, false).unwrap();
    assert_eq!(resting(&db), vec![79.0], "放回");
}

/// 白天误判只存在于官方通道、又只擦到夜里一点边：旧通道那一晚照常显示。
#[test]
fn an_official_nap_does_not_hide_the_band_night_it_touches() {
    let db = Database::in_memory().unwrap();
    Channel::Band.sync(&db, at(0), at(420), 83);
    Channel::Official.sync(&db, at(390), at(660), 44);
    assert_eq!(spans(&db), vec![(at(0), at(420)), (at(390), at(660))]);
    Channel::Official.sync(&db, at(0), at(425), 82);
    assert!(!shown_ids(&db).contains(&Channel::Band.id(at(0), at(420))));
}

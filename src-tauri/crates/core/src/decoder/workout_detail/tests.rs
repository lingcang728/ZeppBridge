use super::*;
use serde_json::json;

#[test]
fn decodes_documented_gps_deltas() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "source": "run.gps",
        "time": "0;2;2;",
        "longitude_latitude": "4004663552,11629333504;16403,8392;;;;14877,8392;",
        "altitude": "-2000000;7800;7772;",
        "heart_rate": "11,80;0,10;7,-6;",
        "speed": "2,1.20;4,2.45;",
        "gait": "2,0,71,160;2,2,74,164;",
        "pause": "1700000060,10,1,2,2;"
    });
    let decoded = decode_workout_detail(
        &raw,
        Some(Utc.timestamp_opt(1_700_000_030, 0).single().unwrap()),
        None,
    )
    .unwrap();
    assert_eq!(decoded.track_id, 1_700_000_000);
    assert_eq!(decoded.route.len(), 3);
    assert!((decoded.route[0].latitude - 40.04663552).abs() < 1e-8);
    assert!((decoded.route[0].longitude - 116.29333504).abs() < 1e-8);
    let second = &decoded.route[1];
    assert!((second.latitude - (40.04663552 + 16403.0 / COORD_FACTOR)).abs() < 1e-8);
    assert_eq!(decoded.route[0].altitude_m, Some(78.0));
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.heart_rate == Some(80)));
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.heart_rate == Some(84)));
    assert_eq!(decoded.pauses.len(), 1);
    assert_eq!(decoded.pauses[0].kind, "manual");
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.stride_cm == Some(71.0)));
}

#[test]
fn altitude_sentinel_variants_are_never_terrain() {
    // Real payloads lead with -2000000 *plus a tail* (-2002110, -2003943
    // observed). An equality guard let those through as ~-20000 m samples.
    for sentinel in ["-2000000", "-2002110", "-2003943"] {
        let raw = json!({
            "trackid": 1_700_000_000i64,
            "time": "0;1;1;",
            "longitude_latitude": "4004663552,11629333504;1,1;1,1;",
            "altitude": format!("{sentinel};1451;1448;"),
        });
        let decoded = decode_workout_detail(&raw, None, None).unwrap();
        // The leading sentinel is backfilled from the first plausible
        // reading, never divided by 100 into terrain.
        assert_eq!(decoded.route[0].altitude_m, Some(14.51), "{sentinel}");
        assert!(
            decoded
                .samples
                .iter()
                .filter_map(|sample| sample.altitude_m)
                .all(|meters| (-1000.0..=10000.0).contains(&meters)),
            "{sentinel} leaked an implausible altitude"
        );
    }
}

#[test]
fn time_delta_altitude_wins_over_the_index_aligned_list() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "longitude_latitude": "4004663552,11629333504;1,1;1,1;",
        "altitude": "-2002110;9900;9900;",
        "time_delta_altitude": "1,3516;1,3518;1,3521;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let altitudes: Vec<Option<f64>> = decoded.route.iter().map(|point| point.altitude_m).collect();
    assert!(
        altitudes.contains(&Some(35.16)) || altitudes.contains(&Some(35.18)),
        "expected the pair series to supply altitude, got {altitudes:?}"
    );
    assert!(!altitudes.contains(&Some(99.0)));
}

#[test]
fn splits_come_from_the_servers_cumulative_distance() {
    // Integrating the per-second speed instead is 0.15% out on a run but
    // 12.6% out on a ride, so splits must read `currentDistance`.
    //
    // 步长是 5 秒一个读数：每秒 400 m 的「跳变」在单调性过滤里就是坏点，
    // 那道门必须先过。最后一条原地踏步的读数让零头有真实的结束时刻。
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;5;5;5;5;5;",
        "currentDistance": "0,0;5,40000;5,100000;5,160000;5,240000;5,240000;",
        "heart_rate": "0,150;5,10;5,0;5,-10;5,0;",
        "time_delta_altitude": "1,1000;5,1200;5,1100;5,1300;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let splits = &decoded.splits;
    assert_eq!(splits.len(), 3, "two full kilometres and a remainder");
    assert_eq!(splits[0].index, 1);
    assert_eq!(splits[1].index, 2);
    assert!(!splits[0].partial);
    assert!(!splits[1].partial);
    assert_eq!(splits[0].distance_m, 1000.0);
    assert_eq!(splits[1].distance_m, 1000.0);

    // The trailing 400 m is flagged, so it is never read as a slow
    // kilometre.
    assert!(splits[2].partial);
    assert_eq!(splits[2].distance_m, 400.0);

    // Pace is only defined where distance and time both moved.
    assert!(splits[0].pace_min_per_km.unwrap() > 0.0);
    assert!(splits[0].avg_hr.is_some());
    assert!(splits[0].max_hr.unwrap() >= splits[0].avg_hr.unwrap());
}

#[test]
fn a_workout_without_distance_reports_no_splits() {
    // Silence is the honest answer: an indoor session with no distance
    // series must not get kilometres invented for it.
    let raw = json!({
        "trackid": 1_700_000_100i64,
        "time": "1;1;1;",
        "heart_rate": "1,120;1,2;1,1;"
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert!(decoded.splits.is_empty());
}

#[test]
fn indoor_without_gps_has_no_route() {
    let raw = json!({
        "trackid": 1_700_000_100i64,
        "time": "1;1;1;",
        "heart_rate": "1,120;1,2;1,-1;"
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert!(decoded.route.is_empty());
    assert!(!decoded.samples.is_empty());
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.heart_rate == Some(121)));
}

#[test]
fn leading_negative_delta_is_the_heart_rate_baseline() {
    // 真实报文的形状（一次「AI 识别活动」）：第一项时间差 -1，值是基准心率，
    // 后面全是差分。基准丢掉的话曲线会从 1 开始、最高只有几十。
    let raw = json!({
        "trackid": 1_700_000_300i64,
        "time": "1;1;1;1;",
        "heart_rate": "-1,105;,1;,1;,-1;,2;"
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let rates: Vec<i32> = decoded
        .samples
        .iter()
        .filter_map(|sample| sample.heart_rate)
        .collect();
    assert!(!rates.is_empty());
    assert_eq!(rates.first(), Some(&106));
    assert_eq!(rates.iter().max(), Some(&108));
    assert!(rates.iter().all(|rate| *rate >= 100), "{rates:?}");
}

#[test]
fn negative_delta_after_the_first_is_still_skipped() {
    // 只有打头的那一项是基准；中间冒出来的负跨度仍是坏点，不能改写基数。
    let raw = json!({
        "trackid": 1_700_000_400i64,
        "time": "1;1;1;",
        "heart_rate": "0,120;1,2;-3,50;1,1;"
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let rates: Vec<i32> = decoded
        .samples
        .iter()
        .filter_map(|sample| sample.heart_rate)
        .collect();
    assert_eq!(rates.iter().max(), Some(&123));
}

#[test]
fn missing_trackid_is_an_error() {
    let raw = json!({ "time": "1;1;" });
    assert!(decode_workout_detail(&raw, None, None).is_err());
}

#[test]
fn empty_heart_rate_does_not_invent_zeros() {
    let raw = json!({
        "data": {
            "trackid": 1_700_000_200i64,
            "time": "1;1;",
            "longitude_latitude": "1,1;2,2;"
        }
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert!(decoded
        .samples
        .iter()
        .all(|sample| sample.heart_rate.is_none()));
    assert_eq!(decoded.route.len(), 2);
}

/// 乱码的 delta 必须让整行消失，不能变成 0 秒。
///
/// 变成 0 的后果不是「少一个样本」，是**这个样本和上一个落到同一个
/// 时间戳上**——采样数看着是对的，配速和功率却是错的，而界面上没有
/// 任何迹象。
#[test]
fn a_malformed_delta_drops_the_row_instead_of_becoming_zero() {
    // 第二对的 delta 是 `x`：读不懂。
    let pairs = parse_delta_pairs(Some(&json!("5,80;x,90;3,100;")), true);
    assert_eq!(pairs, vec![(5, 80), (3, 100)], "读不懂的行应当被丢掉");

    // 空 delta 仍然是协议约定的「下一秒」，不受影响。
    let with_empty = parse_delta_pairs(Some(&json!("5,80;,90;")), true);
    assert_eq!(with_empty, vec![(5, 80), (1, 90)]);

    // 浮点那一路同理。
    let valued = parse_valued_pairs(Some(&json!("2,180.5;oops,200.0;4,210.25;")));
    assert_eq!(valued, vec![(2, 180.5), (4, 210.25)]);
}
/// `currentDistance` 是空的时候，公里分段从云端自己的 `kilo_pace` 来。
///
/// 这份库里 336 条明细有 130 条正是这样：有 `kilo_pace`、没有 `currentDistance`，
/// 于是一段分段都出不来，导出的 .fit 整段跑步只有一圈。GitHub 上那份对拍报告
/// 里「run.fit: 1 圈，Zepp: 8 圈」说的就是它。
#[test]
fn kilo_pace_fills_in_splits_when_cumulative_distance_is_missing() {
    // 三公里，各 300 / 310 / 290 秒；第 6 列是累计秒数，用来自证列没读错。
    //
    // `time` 必须覆盖 kilo_pace 声称的整段时间：一次只持续 4 秒的运动不
    // 可能有 900 秒的公里数，那样的夹具证明不了任何事。这里 0/300/310/290/100
    // 累加是 1000 秒，比三公里多出 100 秒——那 100 秒就是最后那截零头。
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;310;290;100;",
        "currentDistance": "",
        "kilo_pace": "0,300,wtmkqm0228e3,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,310,wtmkqnm0p17s,1,-1,610,310237,71,0,107,0,2,0,164;\
    2,290,wtmkqr93gqgr,1,-1,900,290246,69,0,105,0,1,0,160;",
        "heart_rate": "0,150;300,10;310,0;290,-10;100,0;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(3400.0)).unwrap();
    let splits = &decoded.splits;
    assert_eq!(splits.len(), 4, "三个整公里加一截零头");
    assert_eq!(splits[0].duration_seconds, 300);
    assert_eq!(splits[1].duration_seconds, 310);
    assert_eq!(splits[2].duration_seconds, 290);
    for split in splits.iter().take(3) {
        assert_eq!(split.distance_m, 1000.0);
        assert!(!split.partial);
    }
    // 零头的长度来自汇总距离，不是猜的：3400 - 3000 = 400。
    assert!(splits[3].partial, "最后一截要标成不完整");
    assert_eq!(splits[3].distance_m, 400.0);
    assert_eq!(
        splits.iter().map(|split| split.distance_m).sum::<f64>(),
        3400.0,
        "分段距离合计必须等于总距离，不能悄悄少一截"
    );
}

/// 列对不上就整条拒掉，而不是拿一半当真。
///
/// `kilo_pace` 的列在不同记录之间会挪位：同样宽度下，有的记录第 4 列是平均
/// 心率，有的记录第 13 列才是。所以判断依据不是宽度，而是「序号连续、单圈
/// 秒数累加起来等于累计列」这一条自洽性——它对不上，就说明列读错了。
#[test]
fn a_kilo_pace_series_that_does_not_add_up_is_refused() {
    let inconsistent = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "currentDistance": "",
        // 累计列写的是 300 / 999：第二行 300 + 310 = 610，对不上 999。
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,310,geo,1,-1,999,310237,71,0,107,0,2,0,164;",
        "heart_rate": "0,150;1,10;1,0;",
    });
    let decoded = decode_workout_detail(&inconsistent, None, Some(2000.0)).unwrap();
    assert!(decoded.splits.is_empty(), "对不上就不要，宁可只有整段一圈");

    // 序号跳号同理。
    let out_of_order = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "currentDistance": "",
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    5,310,geo,1,-1,610,310237,71,0,107,0,2,0,164;",
        "heart_rate": "0,150;1,10;1,0;",
    });
    assert!(decode_workout_detail(&out_of_order, None, Some(2000.0))
        .unwrap()
        .splits
        .is_empty());
}

/// 有 `currentDistance` 时不动它：那条路测得更细，逐秒切，不该被兜底顶掉。
#[test]
fn cumulative_distance_still_wins_when_it_is_present() {
    // 同上的 5 秒步长夹具：分段必须仍由 `currentDistance` 切出来，
    // kilo_pace 那 999 秒不该出现。
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;5;5;5;5;5;",
        "currentDistance": "0,0;5,40000;5,100000;5,160000;5,240000;5,240000;",
        // 故意给一份和上面对不上的 kilo_pace：它不该被用到。
        "kilo_pace": "0,999,geo,1,-1,999,999000,69,0,109,0,4,0,164;",
        "heart_rate": "0,150;5,10;5,0;5,-10;5,0;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(2400.0)).unwrap();
    assert_eq!(decoded.splits.len(), 3);
    assert_ne!(decoded.splits[0].duration_seconds, 999);
}

/// 汇总没给距离（室内、没 GPS）时不补零头，而不是编一个长度出来。
#[test]
fn without_a_summary_distance_the_remainder_is_left_out_rather_than_invented() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "currentDistance": "",
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;",
        "heart_rate": "0,150;1,10;1,0;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.splits.len(), 1, "只有那一个整公里");
    assert!(!decoded.splits[0].partial);
    assert_eq!(decoded.splits[0].distance_m, 1000.0);
}
/// 手表自己记的圈，从 `lap` 字段来。
///
/// 这个字段一直在留存的报文里（本机 336 条明细中 32 条带它），从来没被解过。
/// GitHub 上那份 .fit 对拍报告里点名要的就是它：「我经常按圈键，如果你的
/// .fit 里能带上圈数据，那会是我的首选。」
#[test]
fn watch_recorded_laps_are_read_from_the_lap_field() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "heart_rate": "0,150;300,2;300,-2;",
        // 两圈各 500 m / 300 s；第 6 列是累计秒数。
        "lap": "0,300,500,s00000000000,150,300,-20000;\
    1,300,500,s00000000000,152,600,-20000;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    assert_eq!(decoded.laps.len(), 2);
    assert_eq!(decoded.laps[0].index, 1);
    assert_eq!(decoded.laps[0].distance_m, 500.0);
    assert_eq!(decoded.laps[0].duration_seconds, 300);
    assert_eq!(decoded.laps[0].avg_hr, Some(150));
    // 第二圈从第一圈结束的地方开始，不是从运动开头。
    assert_eq!(decoded.laps[1].start_time, decoded.laps[0].end_time);
    assert_eq!(decoded.laps[1].duration_seconds, 300);
}

/// 圈和每公里分段是两回事，谁也不替代谁。
///
/// 一次 5820 m 的跑步可以同时有 5 段公里分段和 14 个 415 m 的圈。塞进同一张
/// 表、或者让其中一个覆盖另一个，「每公里配速」那张图就会突然变成别的东西。
#[test]
fn laps_and_kilometre_splits_coexist() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "currentDistance": "0,0;300,50000;300,100000;",
        "heart_rate": "0,150;300,2;300,-2;",
        "lap": "0,300,500,s00000000000,150,300,-20000;\
    1,300,500,s00000000000,152,600,-20000;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    assert_eq!(decoded.laps.len(), 2, "手表的圈");
    assert!(!decoded.splits.is_empty(), "我们自己切的公里分段还在");
}

/// 和汇总对不上就整份丢掉，而不是拿一半当真。
///
/// 这是最强的两条对账：圈距离加起来要等于运动距离，最后一圈要在运动结束的
/// 时刻收尾。列读错了，两条都过不去——真实的 32 条则两条都过得去。
#[test]
fn laps_that_do_not_add_up_to_the_workout_are_refused() {
    // 圈距离合计 1000 m，汇总说这次跑了 5000 m。
    let wrong_distance = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "heart_rate": "0,150;300,2;300,-2;",
        "lap": "0,300,500,s00000000000,150,300,-20000;\
    1,300,500,s00000000000,152,600,-20000;",
    });
    assert!(
        decode_workout_detail(&wrong_distance, None, Some(5000.0))
            .unwrap()
            .laps
            .is_empty(),
        "距离对不上就不要"
    );

    // 序号跳号。
    let out_of_order = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "heart_rate": "0,150;300,2;300,-2;",
        "lap": "0,300,500,s00000000000,150,300,-20000;\
    7,300,500,s00000000000,152,600,-20000;",
    });
    assert!(decode_workout_detail(&out_of_order, None, Some(1000.0))
        .unwrap()
        .laps
        .is_empty());

    // 累计秒数往回走。
    let backwards = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "heart_rate": "0,150;300,2;300,-2;",
        "lap": "0,300,500,s00000000000,150,600,-20000;\
    1,300,500,s00000000000,152,300,-20000;",
    });
    assert!(decode_workout_detail(&backwards, None, Some(1000.0))
        .unwrap()
        .laps
        .is_empty());
}

/// 没有 `lap` 字段是常态，不是错误：336 条明细里只有 32 条带它。
#[test]
fn a_workout_without_laps_is_not_an_error() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;",
        "heart_rate": "0,150;300,2;",
        "lap": "",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    assert!(decoded.laps.is_empty());
}

/// 心率 0 是「这一圈没测到」，不是「心率为 0」。
#[test]
fn a_zero_heart_rate_on_a_lap_is_absent_not_zero() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;",
        "heart_rate": "0,150;300,2;",
        "lap": "0,300,1000,s00000000000,0,300,-20000;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    assert_eq!(decoded.laps.len(), 1);
    assert_eq!(decoded.laps[0].avg_hr, None);
}

/// 坏报文里的 trackid / 时间增量不能把解码器打崩。
///
/// `Duration::seconds` 和 `DateTime + Duration` 都会在越界时 panic；这里只
/// 允许 ParseError 或把时长夹到 48 小时。
#[test]
fn huge_track_id_or_time_deltas_do_not_panic() {
    let huge_id = json!({
        "trackid": i64::MAX,
        "time": "1;1;",
    });
    let err = decode_workout_detail(&huge_id, None, None).expect_err("i64::MAX 不是合法 unix 时间");
    assert!(
        matches!(err, ZeppBridgeError::ParseError(_)),
        "应当是 ParseError，实际 {err:?}"
    );

    let huge_time = ["2147483647"; 10].join(";");
    let huge_deltas = json!({
        "trackid": 1_700_000_000i64,
        "time": huge_time,
    });
    let decoded =
        decode_workout_detail(&huge_deltas, None, None).expect("时长应被夹到 48h 而不是 panic");
    let span = decoded
        .end_time
        .timestamp()
        .saturating_sub(decoded.start_time.timestamp());
    assert!(span <= MAX_ACTIVITY_SECONDS, "时长 {span} 超过了 48h 上限");

    let near_max = DateTime::<Utc>::MAX_UTC;
    let result = decode_workout_detail(
        &json!({
            "trackid": 1_700_000_000i64,
            "time": "1;",
        }),
        Some(near_max),
        None,
    );
    assert!(
        result.is_ok() || matches!(result, Err(ZeppBridgeError::ParseError(_))),
        "汇总结束时刻极大时不得 panic：{result:?}"
    );
}

/// 差分链上读不懂的一段 = 从那里起位置不可知：截断，不平移。
///
/// 坐标是累积差分，跳过坏段继续累加会得到一条形状正常但整体平移的
/// 假轨迹——地图上看不出任何异常，而每一个点都是错的。
#[test]
fn a_broken_coordinate_delta_truncates_the_route_instead_of_shifting_it() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;2;2;2;",
        "longitude_latitude": "4004663552,11629333504;16403,8392;abc,8392;14877,8392;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.route.len(), 2, "坏段之后的点一个都不许输出");
    assert_eq!(decoded.route_dropped_points, 2);
    // 第 2 点是「原点 + 第一个增量」，没有被坏段平移过。
    let second = &decoded.route[1];
    assert!((second.latitude - (40.04663552 + 16403.0 / COORD_FACTOR)).abs() < 1e-8);
    assert!((second.longitude - (116.29333504 + 8392.0 / COORD_FACTOR)).abs() < 1e-8);
}

/// 累加跑出地球表面同样截断——再往后的坐标都是空中楼阁。
#[test]
fn a_coordinate_that_leaves_the_earth_truncates_the_route() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        // 第二个增量把纬度推过 90°。
        "longitude_latitude": "4004663552,11629333504;6000000000,0;1000,1000;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.route.len(), 1);
    assert_eq!(decoded.route_dropped_points, 2);
    assert!((decoded.route[0].latitude - 40.04663552).abs() < 1e-8);
}

/// `time` 里读不懂的 delta 同理：那之后连时刻都不可知，时长也不许再涨。
#[test]
fn a_broken_time_delta_truncates_both_route_and_duration() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;2;oops;2;",
        "longitude_latitude": "4004663552,11629333504;16403,8392;100,100;100,100;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.route.len(), 2);
    assert_eq!(decoded.route_dropped_points, 2);
    let span = decoded.end_time.timestamp() - decoded.start_time.timestamp();
    assert_eq!(span, 2, "时长只累加到第一个坏 delta 之前");
}

/// 逐秒心率沿用 lap 的 0..=250：300 是贴合不良或传感器坏点，不是心率。
#[test]
fn a_heart_rate_sample_above_the_plausible_ceiling_is_dropped() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        // 累计差分：300 -> 150 -> 151。
        "heart_rate": "0,300;1,-150;1,1;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.samples[0].heart_rate, None, "300 必须被丢掉");
    assert_eq!(decoded.samples[1].heart_rate, Some(150));
    assert_eq!(decoded.samples[2].heart_rate, Some(151));
}

/// 累计距离里的回退和巨跳都是坏点：丢掉该点，不许切出上万个 0 时长分段。
#[test]
fn corrupt_cumulative_distance_points_do_not_create_thousands_of_empty_splits() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;300;300;300;",
        // 一次回退（1500 -> 800）和一次巨跳（800 -> 21,000,000 m），
        // 两个坏点都该被丢掉，而不是各自切出一段 0 时长的分段。
        "currentDistance": "0,0;300,150000;300,80000;300,2100000000;300,240000;",
        // 两个整公里，各 300 秒；行数对得上汇总的 2400 m。
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,300,geo,1,-1,600,300266,69,0,109,0,4,0,164;",
        "heart_rate": "0,150;300,2;300,-2;300,1;300,0;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(2400.0)).unwrap();
    assert!(
        !decoded.splits.is_empty(),
        "currentDistance 被判坏之后应走 kilo_pace 兜底"
    );
    assert!(
        decoded
            .splits
            .iter()
            .all(|split| split.duration_seconds > 0),
        "不允许 0 时长分段：{:?}",
        decoded
            .splits
            .iter()
            .map(|split| split.duration_seconds)
            .collect::<Vec<_>>()
    );
    assert!(
        decoded.splits.len() <= 2400 / 1000 + 2,
        "分段数要和汇总距离同量级：{}",
        decoded.splits.len()
    );
}

/// kilo_pace 行数和汇总距离对不上就整份拒用，和 laps 的对账同一态度。
#[test]
fn a_kilo_pace_row_count_that_disagrees_with_the_summary_is_refused() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "currentDistance": "",
        // 3 整公里，但汇总只有 1500 m——行数对不上距离，一个都别信。
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,300,geo,1,-1,600,300266,69,0,109,0,4,0,164;\
    2,300,geo,1,-1,900,300266,69,0,109,0,4,0,164;",
        "heart_rate": "0,150;300,2;300,-2;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1500.0)).unwrap();
    assert!(
        decoded.splits.is_empty(),
        "行数和汇总距离对不上就不要：{:?}",
        decoded.splits.len()
    );
}

/// 高度和 GPS 共用下标：中间一段读不懂必须留空，不能把后面的高度前移。
#[test]
fn an_unparseable_altitude_keeps_index_alignment() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "longitude_latitude": "4004663552,11629333504;16403,8392;14877,8392;",
        "altitude": "7800;oops;7700;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.route.len(), 3, "高度坏了不等于轨迹点没了");
    assert_eq!(decoded.route[0].altitude_m, Some(78.0));
    assert_eq!(decoded.route[1].altitude_m, None, "读不懂的那一段就是缺测");
    assert_eq!(
        decoded.route[2].altitude_m,
        Some(77.0),
        "后面的高度不许前移到坏段上"
    );
}

/// 坐标累加溢出和跑出地球一样：后面的点位置不可知，截断。
#[test]
fn a_coordinate_cursor_overflow_truncates_the_route() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;1;1;",
        "longitude_latitude": format!(
            "4004663552,11629333504;{},0;1000,1000;",
            i64::MAX
        ),
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    assert_eq!(decoded.route.len(), 1);
    assert_eq!(decoded.route_dropped_points, 2);
    assert!((decoded.route[0].latitude - 40.04663552).abs() < 1e-8);
}

/// #139：一位 Balance 2 用户 127 条带 `pause` 的明细，一条暂停都没入库。
/// 种类不是 2 / 3 的行以前整行丢掉；现在种类只当标签，区间照收。
#[test]
fn pauses_of_any_kind_are_kept() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;600;",
        "pause": "1700000060,10,-1,-1,1;1700000100,20,-1,-1,4;1700000200,30,-1,-1,2;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let kinds: Vec<&str> = decoded.pauses.iter().map(|p| p.kind.as_str()).collect();
    assert_eq!(kinds, vec!["other", "other", "manual"]);
    let total: i64 = decoded
        .pauses
        .iter()
        .map(|p| (p.end_time - p.start_time).num_seconds())
        .sum();
    assert_eq!(total, 60);
}

/// 起点写成毫秒、或写成相对开始的秒数，都要落到同一个时刻。
#[test]
fn pause_start_in_millis_or_relative_seconds_lands_on_the_same_moment() {
    for pause in ["1700000060000,10000,-1,-1,2;", "60,10,-1,-1,2;"] {
        let raw = json!({ "trackid": 1_700_000_000i64, "time": "0;600;", "pause": pause });
        let decoded = decode_workout_detail(&raw, None, None).unwrap();
        assert_eq!(decoded.pauses.len(), 1, "{pause}");
        assert_eq!(
            decoded.pauses[0].start_time.timestamp(),
            1_700_000_060,
            "{pause}"
        );
        assert_eq!(
            decoded.pauses[0].end_time.timestamp(),
            1_700_000_070,
            "{pause}"
        );
    }
}

/// 读出来不在这次运动里的暂停是列读错了，不收。
#[test]
fn a_pause_before_the_workout_is_dropped() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;600;",
        "pause": "1600000000,10,-1,-1,2;",
    });
    assert!(decode_workout_detail(&raw, None, None)
        .unwrap()
        .pauses
        .is_empty());
}

/// `[5]` 是墙钟累计（含暂停）的 kilo_pace：边界按 `[5]` 放，暂停算进那一公里。
#[test]
fn kilo_pace_with_wall_clock_elapsed_places_boundaries_after_pauses() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;400;400;",
        "currentDistance": "",
        // 第二公里里停了 60 秒：运动 310 s，墙钟 300 → 670。
        "pause": "1700000400,60,-1,-1,2;",
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,310,geo,1,-1,670,310237,71,0,107,0,2,0,164;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(2000.0)).unwrap();
    assert_eq!(decoded.splits.len(), 2);
    assert_eq!(decoded.splits[0].duration_seconds, 300);
    assert_eq!(decoded.splits[1].end_time.timestamp(), 1_700_000_670);
}

/// `[5]` 是运动用时累计时，边界要按暂停往后推，不能停表 60 秒后每个边界都早一分钟。
#[test]
fn kilo_pace_moving_time_is_shifted_by_earlier_pauses() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;400;400;",
        "currentDistance": "",
        "pause": "1700000100,60,-1,-1,2;",
        "kilo_pace": "0,300,geo,1,-1,300,300266,69,0,109,0,4,0,164;\
    1,310,geo,1,-1,610,310237,71,0,107,0,2,0,164;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(2000.0)).unwrap();
    assert_eq!(decoded.splits.len(), 2);
    assert_eq!(decoded.splits[0].end_time.timestamp(), 1_700_000_360);
    assert_eq!(decoded.splits[1].end_time.timestamp(), 1_700_000_670);
}

/// 手表的累计距离只落在有读数的那一秒，FIT 的 `record.distance` 就写它。
#[test]
fn samples_carry_the_watchs_cumulative_distance_only_where_it_was_read() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;10;",
        "currentDistance": "5,1500;5,3000;",
    });
    let decoded = decode_workout_detail(&raw, None, None).unwrap();
    let with_distance: Vec<(i64, f64)> = decoded
        .samples
        .iter()
        .filter_map(|s| {
            s.distance_m
                .map(|d| (s.timestamp.timestamp() - 1_700_000_000, d))
        })
        .collect();
    assert_eq!(with_distance, vec![(5, 15.0), (10, 30.0)]);
}

/// #159：`currentDistance` 写成带小数的厘米（`100000.00000`）也要读出来，
/// 不然累计距离一个读数都没有，公里分段全丢。
#[test]
fn a_cumulative_distance_written_with_decimals_is_kept() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;5;5;5;5;5;",
        "currentDistance": "0,0.00000;5,40000.00000;5,100000.00000;5,160000.00000;5,240000.00000;5,240000.00000;",
        "heart_rate": "0,150;5,10;5,0;5,-10;5,0;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(2400.0)).unwrap();
    assert_eq!(decoded.splits.len(), 3, "两个整公里加一截零头");
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.distance_m == Some(1000.0)));
}

/// #159：`[5]` 每公里比 `[1]` 多 1 秒（取整差），逐公里看都在容差里，
/// 不能因为累计到第三公里差了 3 秒就整份拒掉。
#[test]
fn kilo_pace_one_second_slower_per_kilometre_still_splits() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;400;400;400;400;",
        "currentDistance": "",
        "kilo_pace": "0,300,geo,1,-1,301,300266,69,0,109,0,4,0,164;\
    1,300,geo,1,-1,602,300266,69,0,109,0,4,0,164;\
    2,300,geo,1,-1,903,300266,69,0,109,0,4,0,164;\
    3,300,geo,1,-1,1204,300266,69,0,109,0,4,0,164;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(4500.0)).unwrap();
    assert_eq!(decoded.splits.len(), 5, "四个整公里加一截零头");
    assert!(decoded
        .splits
        .iter()
        .take(4)
        .all(|split| split.duration_seconds == 300));
}

/// 泳池场次的一行 `lap`：只填测试关心的列，其余补 0。
fn pool_row(index: usize, kind: &str, swim_ms: i64, stroke: &str) -> String {
    let mut columns = vec!["0".to_owned(); 70];
    columns[0] = index.to_string();
    columns[1] = "999".into();
    columns[2] = if kind == "7" { "25" } else { "50" }.into();
    columns[4] = "130".into();
    columns[9] = "1.6".into();
    columns[12] = "0.5".into();
    columns[13] = "14".into();
    columns[14] = "54".into();
    columns[18] = kind.into();
    columns[26] = stroke.into();
    columns[43] = swim_ms.to_string();
    columns[53] = "1.8".into();
    columns[67] = "150".into();
    columns.join(",")
}

/// 按距离自动计圈的行夹在逐趟的行中间，编号各排各的。
fn pool_detail() -> Value {
    let rows = [
        pool_row(0, "7", 40_200, "1"),
        pool_row(1, "7", 41_400, "1"),
        pool_row(0, "5", 81_600, "0"),
        pool_row(2, "7", 45_100, "2"),
        pool_row(3, "7", 43_700, "9"),
        pool_row(1, "5", 88_800, "0"),
    ];
    json!({
        "trackid": 1_700_000_000i64,
        "time": "0;400;",
        "heart_rate": "0,120;400,2;",
        "pool_swim_pace": "40,1.6;41,1.64;60,0;45,1.8;44,1.76;20,0;",
        "lap": rows.join(";"),
    })
}

#[test]
fn pool_lengths_come_from_the_length_rows_and_the_swim_timeline() {
    let decoded = decode_workout_detail(&pool_detail(), None, Some(100.0)).unwrap();
    assert_eq!(decoded.laps.len(), 4);
    let at = |seconds: i64| Utc.timestamp_opt(1_700_000_000 + seconds, 0).unwrap();
    let times: Vec<_> = decoded
        .laps
        .iter()
        .map(|lap| (lap.start_time, lap.end_time))
        .collect();
    assert_eq!(
        times,
        [
            (at(0), at(40)),
            (at(40), at(81)),
            (at(141), at(186)),
            (at(186), at(230)),
        ]
    );
    let pool: Vec<_> = decoded
        .laps
        .iter()
        .map(|lap| lap.pool.clone().unwrap())
        .collect();
    let strokes: Vec<_> = pool.iter().map(|row| row.stroke.as_deref()).collect();
    // 没核对过的编号不猜名字，原码留着。
    assert_eq!(
        strokes,
        [
            Some("breaststroke"),
            Some("breaststroke"),
            Some("freestyle"),
            None
        ]
    );
    assert_eq!(pool[3].stroke_code, Some(9));
    // 没歇是 0；最后一趟后面那截不算组间歇。
    let rests: Vec<_> = pool.iter().map(|row| row.rest_after_seconds).collect();
    assert_eq!(rests, [Some(0), Some(60), Some(0), None]);
    assert_eq!(pool[0].stroke_rate_spm, Some(30.0));
    assert_eq!(pool[0].stroke_count, Some(14));
    assert_eq!(pool[0].swolf, Some(54));
    assert_eq!(pool[0].pace_s_per_100m, Some(160.0));
    assert_eq!(pool[0].distance_per_stroke_m, Some(1.8));
    assert_eq!(pool[0].swim_ms, Some(40_200));
    assert_eq!(decoded.laps[0].avg_hr, Some(130));
    // 第 67 列没核对过，不当最大心率用；池边休息也不变成暂停。
    assert_eq!(decoded.laps[0].max_hr, None);
    assert!(decoded.pauses.is_empty());
    assert!(decoded.strength_sets.is_empty());
}

/// 两边对不上就整场不按趟读：宁可没有，不给错的。
#[test]
fn pool_lengths_that_disagree_with_the_timeline_are_refused() {
    let without_pool = |raw: Value, distance: f64| {
        decode_workout_detail(&raw, None, Some(distance))
            .unwrap()
            .laps
            .iter()
            .all(|lap| lap.pool.is_none())
    };
    let mut fewer = pool_detail();
    fewer["pool_swim_pace"] = json!("40,1.6;41,1.64;60,0;45,1.8;");
    assert!(without_pool(fewer, 100.0));
    let mut slower = pool_detail();
    slower["pool_swim_pace"] = json!("40,1.6;41,1.64;60,0;45,1.8;60,1.76;");
    assert!(without_pool(slower, 100.0));
    let mut broken = pool_detail();
    broken["pool_swim_pace"] = json!("40,1.6;nope;");
    assert!(without_pool(broken, 100.0));
    assert!(without_pool(pool_detail(), 1000.0));
}

#[test]
fn memo_reads_only_the_summary_of_the_json_note() {
    let note = serde_json::json!({
        "data": {"trackid": 1_700_000_000, "memo": "{\"groupMemos\":[],\"onlyUpdateSummary\":true,\"summary\":\"  Leg day\nfelt heavy \"}"}
    });
    assert_eq!(memo_summary(&note).as_deref(), Some("Leg day\nfelt heavy"));
    let empty = serde_json::json!({"data": {"trackid": 1_700_000_000, "memo": ""}});
    assert_eq!(memo_summary(&empty), None);
    let blank_summary = serde_json::json!({
        "data": {"trackid": 1_700_000_000, "memo": "{\"groupMemos\":[],\"summary\":\"  \"}"}
    });
    assert_eq!(memo_summary(&blank_summary), None);
    let plain = serde_json::json!({"data": {"trackid": 1_700_000_000, "memo": "easy run"}});
    assert_eq!(memo_summary(&plain).as_deref(), Some("easy run"));
}

/// 一行 60 列的 `lap`：间歇课一段。数值是虚构的，列的位置照真实报文。
fn interval_row(
    index: usize,
    seconds: i64,
    metres: i64,
    hr: i64,
    elapsed: i64,
    kind: i64,
) -> String {
    let mut columns = vec!["0".to_owned(); 60];
    columns[0] = index.to_string();
    columns[1] = seconds.to_string();
    columns[2] = metres.to_string();
    columns[3] = "s00000000000".to_owned();
    columns[4] = hr.to_string();
    columns[5] = elapsed.to_string();
    columns[6] = "-20000".to_owned();
    columns[9] = format!("{:.3}", seconds as f64 / metres as f64);
    columns[15] = "21".to_owned();
    columns[16] = "172".to_owned();
    columns[27] = kind.to_string();
    columns[43] = (seconds * 1000 + 480).to_string();
    columns[45] = "138".to_owned();
    columns.join(",")
}

#[test]
fn interval_laps_carry_kind_and_watch_stats() {
    let rows = [
        interval_row(0, 300, 900, 130, 300, 1),
        interval_row(1, 100, 400, 170, 400, 2),
        interval_row(2, 60, 100, 150, 460, 3),
        interval_row(3, 120, 400, 140, 580, 4),
    ];
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;580;",
        "heart_rate": "0,150;580,2;",
        "lap": rows.join(";"),
    });
    let decoded = decode_workout_detail(&raw, None, Some(1800.0)).unwrap();
    assert_eq!(decoded.laps.len(), 4);
    let kinds: Vec<_> = decoded
        .laps
        .iter()
        .map(|lap| lap.stats.as_ref().and_then(|stats| stats.kind))
        .collect();
    assert_eq!(
        kinds,
        vec![
            Some(LapKind::Warmup),
            Some(LapKind::Work),
            Some(LapKind::Rest),
            Some(LapKind::Cooldown)
        ]
    );
    let work = decoded.laps[1].stats.as_ref().unwrap();
    assert_eq!(work.moving_ms, Some(100_480));
    assert_eq!(work.pace_s_per_km, Some(250.0));
    assert_eq!(work.cadence_spm, Some(172.0));
    assert_eq!(work.stride_cm, Some(138.0));
    assert_eq!(work.calories_kcal, Some(21.0));
}

#[test]
fn manual_laps_have_stats_but_no_kind() {
    let mut row = interval_row(0, 300, 1000, 150, 300, -1);
    // 尾巴上那种没法跑出来的步幅不收；毫秒和秒对不上也不收。
    let mut columns: Vec<String> = row.split(',').map(str::to_owned).collect();
    columns[45] = "745".to_owned();
    columns[43] = "9000".to_owned();
    row = columns.join(",");
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;",
        "heart_rate": "0,150;300,2;",
        "lap": row,
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    let stats = decoded.laps[0].stats.as_ref().unwrap();
    assert_eq!(stats.kind, None);
    assert_eq!(stats.stride_cm, None);
    assert_eq!(stats.moving_ms, None);
    assert_eq!(stats.cadence_spm, Some(172.0));
}

#[test]
fn short_lap_rows_have_no_stats() {
    let raw = json!({
        "trackid": 1_700_000_000i64,
        "time": "0;300;300;",
        "heart_rate": "0,150;300,2;300,-2;",
        "lap": "0,300,500,s00000000000,150,300,-20000;\
    1,300,500,s00000000000,152,600,-20000;",
    });
    let decoded = decode_workout_detail(&raw, None, Some(1000.0)).unwrap();
    assert!(decoded.laps.iter().all(|lap| lap.stats.is_none()));
}

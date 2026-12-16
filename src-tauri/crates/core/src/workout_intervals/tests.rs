use super::*;
use crate::decoder::LapStats;
use chrono::TimeZone;

/// 虚构的一节课，从 t=0 开始按顺序一段接一段。
struct Course {
    at: i64,
    laps: Vec<WorkoutLapRow>,
    samples: Vec<WorkoutSeriesSample>,
}

impl Course {
    fn new() -> Self {
        Self {
            at: 0,
            laps: Vec::new(),
            samples: Vec::new(),
        }
    }

    fn time(second: i64) -> String {
        (Utc.with_ymd_and_hms(2026, 3, 1, 10, 0, 0).unwrap() + chrono::Duration::seconds(second))
            .to_rfc3339()
    }

    /// 一段：`hr` 给出段里每 10 秒一个的心率读数。
    fn lap(mut self, kind: Option<LapKind>, seconds: i64, metres: f64, hr: &[i32]) -> Self {
        let start = self.at;
        for (step, value) in hr.iter().enumerate() {
            self.samples.push(WorkoutSeriesSample {
                timestamp: Self::time(start + step as i64 * 10),
                heart_rate: Some(*value),
                ..Default::default()
            });
        }
        self.laps.push(WorkoutLapRow {
            index: self.laps.len() as i32,
            start_time: Self::time(start),
            end_time: Self::time(start + seconds),
            distance_m: metres,
            duration_seconds: seconds,
            avg_hr: Some(hr.iter().sum::<i32>() / hr.len().max(1) as i32),
            max_hr: None,
            avg_cadence_spm: None,
            pool: None,
            stats: Some(LapStats {
                kind,
                moving_ms: Some(seconds * 1000),
                pace_s_per_km: (metres > 0.0).then(|| seconds as f64 * 1000.0 / metres),
                ..Default::default()
            }),
        });
        self.at += seconds;
        self
    }
}

#[test]
fn picks_fast_reps_and_the_recovery_right_after_each() {
    let course = Course::new()
        .lap(Some(LapKind::Warmup), 600, 1500.0, &[120, 130, 135])
        .lap(Some(LapKind::Work), 96, 400.0, &[150, 165, 172])
        .lap(Some(LapKind::Rest), 90, 60.0, &[176, 168, 150, 140])
        .lap(Some(LapKind::Work), 100, 400.0, &[150, 168, 175])
        .lap(Some(LapKind::Rest), 90, 60.0, &[178, 170, 155, 148])
        .lap(Some(LapKind::Work), 104, 400.0, &[152, 170, 178])
        // 提前结束：手表把剩下的段几秒钟收尾。
        .lap(Some(LapKind::Rest), 4, 5.0, &[178])
        .lap(Some(LapKind::Cooldown), 300, 700.0, &[150, 140]);
    let summary = summarize(&course.laps, &course.samples, Some(380.0)).unwrap();
    assert_eq!(summary.reps.len(), 3);
    assert_eq!(summary.reps[0].lap_index, 1);
    assert_eq!(summary.reps[0].pace_s_per_km, 240.0);
    let first = summary.reps[0].recovery.as_ref().unwrap();
    assert_eq!(
        (first.peak_hr, first.end_hr, first.drop_bpm),
        (176, 140, 36)
    );
    assert_eq!(summary.reps[1].recovery.as_ref().unwrap().drop_bpm, 30);
    assert!(summary.reps[2].recovery.is_none(), "4 秒的收尾段不算恢复");
    assert_eq!(summary.fast_pace_s_per_km, 250.0);
    assert_eq!(summary.recovery_drop_bpm, Some(33.0));
}

/// 乳酸阈区间跑那种：快慢交替、全标「训练」。慢于整场平均的是慢跑间歇，算恢复不算快段。
#[test]
fn slow_work_segments_are_jogs_not_reps() {
    let course = Course::new()
        .lap(Some(LapKind::Warmup), 400, 1000.0, &[130])
        .lap(Some(LapKind::Work), 300, 1200.0, &[170, 182])
        .lap(Some(LapKind::Work), 400, 450.0, &[184, 170, 160, 158])
        .lap(Some(LapKind::Work), 290, 1200.0, &[165, 184])
        .lap(Some(LapKind::Work), 400, 430.0, &[186, 162]);
    let summary = summarize(&course.laps, &course.samples, Some(370.0)).unwrap();
    let laps: Vec<i32> = summary.reps.iter().map(|rep| rep.lap_index).collect();
    assert_eq!(laps, vec![1, 3]);
    assert_eq!(summary.reps[0].recovery.as_ref().unwrap().lap_index, 2);
    assert_eq!(summary.reps[1].recovery.as_ref().unwrap().drop_bpm, 24);
}

/// 法特莱克开头的轻松跑也标「训练」，比整场平均慢，不算快段。
#[test]
fn an_easy_opening_block_is_not_a_rep() {
    let course = Course::new()
        .lap(Some(LapKind::Work), 900, 2300.0, &[150])
        .lap(Some(LapKind::Work), 60, 320.0, &[165])
        .lap(Some(LapKind::Recovery), 60, 150.0, &[175, 168])
        .lap(Some(LapKind::Work), 120, 530.0, &[180])
        .lap(Some(LapKind::Recovery), 120, 280.0, &[188, 160]);
    let summary = summarize(&course.laps, &course.samples, Some(375.0)).unwrap();
    assert_eq!(
        summary
            .reps
            .iter()
            .map(|rep| rep.lap_index)
            .collect::<Vec<_>>(),
        vec![1, 3]
    );
}

#[test]
fn not_an_interval_session() {
    let mut manual = Course::new()
        .lap(None, 300, 1000.0, &[150])
        .lap(None, 300, 1000.0, &[152]);
    assert!(summarize(&manual.laps, &manual.samples, Some(300.0)).is_none());
    // 只有一段快段：不成对比，不出。
    manual = Course::new()
        .lap(Some(LapKind::Warmup), 600, 1500.0, &[130])
        .lap(Some(LapKind::Work), 96, 400.0, &[170])
        .lap(Some(LapKind::Cooldown), 600, 1300.0, &[140]);
    assert!(summarize(&manual.laps, &manual.samples, Some(380.0)).is_none());
}

/// 没有整场配速时拿「训练」段配速的中位数分界。
#[test]
fn falls_back_to_the_median_work_pace() {
    let course = Course::new()
        .lap(Some(LapKind::Work), 100, 400.0, &[170])
        .lap(Some(LapKind::Work), 200, 400.0, &[150])
        .lap(Some(LapKind::Work), 98, 400.0, &[172])
        .lap(Some(LapKind::Work), 210, 400.0, &[150]);
    let summary = summarize(&course.laps, &course.samples, None).unwrap();
    assert_eq!(
        summary
            .reps
            .iter()
            .map(|rep| rep.lap_index)
            .collect::<Vec<_>>(),
        vec![0, 2]
    );
}

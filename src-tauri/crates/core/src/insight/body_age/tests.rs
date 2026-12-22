use super::series::*;
use super::*;
use chrono::{DateTime, FixedOffset, NaiveDateTime, TimeZone, Utc};
use std::collections::BTreeMap;

fn day(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
}

/// 2026-07-06 是周一。
fn monday() -> NaiveDate {
    day("2026-07-06")
}

fn settings() -> BodyAgeSettings {
    BodyAgeSettings {
        birth_month: Some("1986-07".into()),
        sex: Some(Sex::Male),
        strength_confirmed: Some(true),
        ..Default::default()
    }
}

fn age() -> f64 {
    age_on("1986-07", monday()).unwrap()
}

/// 每一项都等于同龄典型值的人。
fn typical_day() -> DayObservation {
    // 中区间分钟 × 3 / 60 × 7 = 典型的 MET-小时/周；没有高强度。
    let moderate = contract::aerobic_typical(age()) * 60.0 / 3.0 / 7.0;
    DayObservation {
        worn_slots: 44,
        steps: Some(contract::steps_typical(age())),
        moderate_minutes: Some(moderate),
        vigorous_minutes: Some(0.0),
        resting_hr: Some(contract::resting_hr_typical(age(), Sex::Male)),
        sleep_minutes: Some(contract::SLEEP_TYPICAL_HOURS * 60.0),
    }
}

fn typical_person() -> Observations {
    Observations {
        days: (1..=180)
            .map(|back| (monday() - Duration::days(back), typical_day()))
            .collect(),
        vo2max: vec![(
            monday() - Duration::days(10),
            contract::vo2max_norm(age(), Sex::Male).1,
        )],
        strength: Vec::new(),
        regularity: None,
    }
}

fn run(observations: &Observations) -> BodyAgeReport {
    evaluate(observations, &settings(), monday())
}

fn face(report: &BodyAgeReport, factor: Factor) -> &FactorReport {
    report.factors.iter().find(|f| f.factor == factor).unwrap()
}

fn difference(report: &BodyAgeReport) -> f64 {
    report.difference_years.unwrap()
}

/* 十条必须钉住的场景 */

#[test]
fn case_01_a_tiny_change_in_one_factor_moves_the_age_by_a_tiny_amount() {
    let years = |second: f64| {
        let term = |ell| Term {
            weight: 0.75,
            ell,
            se: 0.0,
        };
        combine(&[term(0.200), term(second)]).total / contract::GOMPERTZ_B
    };
    assert!((years(-0.199) - years(-0.201)).abs() < 0.05);
}

#[test]
fn case_02_a_person_typical_for_their_age_comes_out_at_their_own_age() {
    for sex in [Sex::Male, Sex::Female, Sex::Unspecified] {
        let mut settings = settings();
        settings.sex = Some(sex);
        let mut person = typical_person();
        for observed in person.days.values_mut() {
            observed.resting_hr = Some(contract::resting_hr_typical(age(), sex));
        }
        person.vo2max[0].1 = contract::vo2max_norm(age(), sex).1;
        let report = evaluate(&person, &settings, monday());
        assert_eq!(report.status, BodyAgeStatus::Ready);
        assert!(difference(&report).abs() < 0.05, "{sex:?}");
        assert!((report.completeness - 1.0).abs() < 1e-9);
        assert_eq!(report.completeness_level, "high");
    }
}

#[test]
fn case_03_a_week_in_bed_with_the_watch_on_counts_and_makes_steps_worse() {
    let usual = typical_person();
    let mut in_bed = usual.clone();
    for back in 1..=7 {
        let date = monday() - Duration::days(back);
        in_bed.days.get_mut(&date).unwrap().steps = Some(180.0);
    }
    let (usual, in_bed) = (run(&usual), run(&in_bed));
    let (before, after) = (face(&usual, Factor::Steps), face(&in_bed, Factor::Steps));
    assert_eq!(after.days_used, before.days_used);
    assert!(after.years.unwrap() > before.years.unwrap() + 0.1);
}

#[test]
fn case_04_missing_days_lower_completeness_and_pull_towards_the_actual_age() {
    let mut inactive = typical_person();
    for observed in inactive.days.values_mut() {
        observed.steps = Some(3000.0);
        observed.resting_hr = Some(80.0);
    }
    let full = run(&inactive);
    // 固定的「随机」：每 5 天只留 2 天，和星期无关。
    let mut sparse = inactive.clone();
    let mut index = 0;
    sparse.days.retain(|_, _| {
        index += 1;
        (index * 7) % 5 < 2
    });
    assert_eq!(sparse.days.len(), 72);
    let sparse = run(&sparse);
    assert_eq!(sparse.status, BodyAgeStatus::Ready);
    assert!(sparse.completeness < full.completeness - 0.1);
    assert!(difference(&sparse) > 0.0 && difference(&sparse) < difference(&full));

    // 再少就不出数，只说还差几天。
    let mut barely = inactive;
    barely.days = barely.days.into_iter().rev().take(9).collect();
    let report = run(&barely);
    assert_eq!(report.status, BodyAgeStatus::NotEnoughData);
    assert_eq!(report.estimated_age, None);
    assert_eq!(report.range, None);
    let steps = face(&report, Factor::Steps);
    assert_eq!(steps.status, FactorStatus::TooFewDays);
    assert_eq!((steps.days_used, steps.days_needed), (9, 5));
    assert!(report.factors.iter().all(|f| f.years.is_none()));
}

#[test]
fn case_05_a_vo2max_gap_after_changing_watches_is_missing_not_zero() {
    let mut person = typical_person();
    person.vo2max = vec![(monday() - Duration::days(200), 45.0)];
    let report = run(&person);
    let vo2max = face(&report, Factor::Vo2max);
    assert_eq!(vo2max.status, FactorStatus::Stale);
    assert_eq!(vo2max.years, None);
    assert!(report.completeness < 1.0);
    // 其余几面照常，总数没有被一个 0 拉歪。
    assert!(difference(&report).abs() < 0.05);

    person.vo2max.clear();
    assert_eq!(
        face(&run(&person), Factor::Vo2max).status,
        FactorStatus::NoData
    );

    // 90 天内满分，135 天一半。
    for (days, expected) in [(89, 1.0), (90, 1.0), (135, 0.5), (180, 0.0)] {
        person.vo2max = vec![(monday() - Duration::days(days), 45.0)];
        let coverage = face(&run(&person), Factor::Vo2max).coverage;
        assert!((coverage - expected).abs() < 1e-9, "{days}");
    }
}

#[test]
fn case_06_a_band_without_workouts_or_a_scale_still_has_enough_faces() {
    let mut person = typical_person();
    person.vo2max.clear();
    let mut settings = settings();
    settings.strength_confirmed = None;
    let report = evaluate(&person, &settings, monday());
    assert_eq!(report.status, BodyAgeStatus::Ready);
    let counted: Vec<Factor> = report
        .factors
        .iter()
        .filter(|f| f.status == FactorStatus::Counted)
        .map(|f| f.factor)
        .collect();
    use Factor::*;
    assert_eq!(counted, [Sleep, Steps, Aerobic, RestingHr]);
}

#[test]
fn case_07_strength_is_missing_until_the_habit_is_confirmed() {
    let mut person = typical_person();
    person.strength = vec![(monday() - Duration::days(3), 45.0)];
    for confirmed in [None, Some(false)] {
        let mut settings = settings();
        settings.strength_confirmed = confirmed;
        let report = evaluate(&person, &settings, monday());
        let strength = face(&report, Factor::Strength);
        assert_eq!(strength.status, FactorStatus::Unconfirmed);
        assert_eq!(strength.years, None);
        assert!(report.completeness < 1.0);
    }
    // 确认过、又一次都没练：那就是真的 0 分钟，等于典型值。
    person.strength.clear();
    let report = run(&person);
    let strength = face(&report, Factor::Strength);
    assert_eq!(strength.status, FactorStatus::Counted);
    assert_eq!(strength.parts[0].value, 0.0);
    assert!(strength.years.unwrap().abs() < 1e-9);
}

/// 欧洲中部时间，只管 2026 年：3 月 29 日 01:00 UTC 起 +2，10 月 25 日 01:00 UTC 起 +1。
#[derive(Clone, Copy, Debug)]
struct Berlin2026;

impl TimeZone for Berlin2026 {
    type Offset = FixedOffset;
    fn from_offset(_: &FixedOffset) -> Self {
        Berlin2026
    }
    fn offset_from_local_date(&self, _: &NaiveDate) -> chrono::MappedLocalTime<FixedOffset> {
        unreachable!("只从 UTC 换算到本地")
    }
    fn offset_from_local_datetime(
        &self,
        _: &NaiveDateTime,
    ) -> chrono::MappedLocalTime<FixedOffset> {
        unreachable!("只从 UTC 换算到本地")
    }
    fn offset_from_utc_date(&self, utc: &NaiveDate) -> FixedOffset {
        self.offset_from_utc_datetime(&utc.and_hms_opt(0, 0, 0).unwrap())
    }
    fn offset_from_utc_datetime(&self, utc: &NaiveDateTime) -> FixedOffset {
        let from = day("2026-03-29").and_hms_opt(1, 0, 0).unwrap();
        let to = day("2026-10-25").and_hms_opt(1, 0, 0).unwrap();
        let summer = (from..to).contains(utc);
        FixedOffset::east_opt(if summer { 7200 } else { 3600 }).unwrap()
    }
}

fn sleep(start: DateTime<Utc>, hours: f64) -> SleepSpan {
    SleepSpan {
        start,
        end: start + Duration::minutes((hours * 60.0) as i64),
        asleep_minutes: hours * 60.0,
        awake: Vec::new(),
    }
}

/// 20 天，每晚 22:00 UTC 睡 7.5 小时，中间跨过 3 月 29 日的夏令时。
fn twenty_days() -> (DateTime<Utc>, WornSlots, Vec<SleepSpan>) {
    let start = Utc.with_ymd_and_hms(2026, 3, 20, 0, 0, 0).unwrap();
    let slots = (slot_of(start)..slot_of(start + Duration::days(20))).collect();
    let nights = (0..19)
        .map(|n| sleep(start + Duration::hours(22) + Duration::days(n), 7.5))
        .collect();
    (start, slots, nights)
}

#[test]
fn case_08_nights_across_midnight_time_zones_and_clock_changes_stay_right() {
    fn check<Tz: TimeZone>(name: &str, tz: &Tz) -> BTreeMap<NaiveDate, DayObservation> {
        let (_, slots, nights) = twenty_days();
        let mut days = BTreeMap::new();
        add_worn_slots(&mut days, &slots, tz);
        add_main_sleep(&mut days, &nights, &slots, tz);
        // 一晚一格，归在醒来那天，每晚都还是 7.5 小时。
        let minutes: Vec<f64> = days.values().filter_map(|d| d.sleep_minutes).collect();
        assert_eq!(minutes, vec![450.0; 19], "{name}");
        assert_eq!(median(&minutes), Some(450.0));
        assert_eq!(days.values().map(|d| d.worn_slots).sum::<usize>(), 20 * 48);
        days
    }
    check("Tokyo", &FixedOffset::east_opt(9 * 3600).unwrap());
    check("Honolulu", &FixedOffset::west_opt(10 * 3600).unwrap());
    let berlin = check("Berlin", &Berlin2026);
    assert!(berlin[&day("2026-03-21")].sleep_minutes.is_some());
    // 拨快那天只有 23 小时。
    assert_eq!(berlin[&day("2026-03-28")].worn_slots, 48);
    assert_eq!(berlin[&day("2026-03-29")].worn_slots, 46);

    // 有睡眠记录、那段时间却没有心率：不算有效夜。
    let (_, _, nights) = twenty_days();
    let mut days = BTreeMap::new();
    add_main_sleep(&mut days, &nights, &WornSlots::new(), &Utc);
    assert!(days.is_empty());
}

#[test]
fn case_08_sleep_regularity_leaves_unworn_time_out() {
    let (start, slots, nights) = twenty_days();
    // 停在最后一晚睡前：那一觉还没有记录，不能当成醒着。
    let end = start + Duration::days(19) + Duration::hours(22);
    let from = start + Duration::days(1);
    let regular = sleep_regularity(&nights, &slots, from, end).unwrap();
    assert!((regular.sri - 100.0).abs() < 1e-9);

    // 隔天推迟 6 小时：24 小时里有 12 小时对不上，SRI 在 0 附近。
    let shifted: Vec<SleepSpan> = nights
        .iter()
        .enumerate()
        .map(|(n, night)| sleep(night.start + Duration::hours(6 * (n as i64 % 2)), 7.5))
        .collect();
    let irregular = sleep_regularity(&shifted, &slots, from, end).unwrap();
    assert!(irregular.sri.abs() < 8.0, "{}", irregular.sri);

    // 没戴的两天是「未知」，不会被当成醒着；配对不到 7 天就不给数。
    let at = |day: i64| slot_of(start + Duration::days(day));
    let gap: WornSlots = slots
        .iter()
        .copied()
        .filter(|slot| !(at(8)..at(10)).contains(slot))
        .collect();
    let recorded: Vec<SleepSpan> = nights
        .iter()
        .filter(|night| gap.contains(&slot_of(night.start)))
        .cloned()
        .collect();
    let gapped = sleep_regularity(&recorded, &gap, from, end).unwrap();
    // 第 9 天晚上那一觉没记到，醒来那半边落在戴表之后，只差这几个小时。
    assert!(gapped.sri > 94.0, "{}", gapped.sri);
    assert!(gapped.paired_days < regular.paired_days);
    let short: WornSlots = slots.iter().copied().filter(|s| *s < at(6)).collect();
    assert_eq!(sleep_regularity(&nights, &short, from, end), None);
}

#[test]
fn case_09_every_curve_has_its_published_shape() {
    let falling = |curve: &dyn Fn(f64) -> f64, from: f64, to: f64| {
        let at = |i: i32| curve(from + (to - from) * f64::from(i) / 400.0);
        (0..400).all(|i| at(i + 1) <= at(i) + 1e-12)
    };
    for age in [25.0, 45.0, 58.0, 62.0, 75.0] {
        let steps = |x| contract::steps_ln_hr(x, age);
        assert!(falling(&steps, 0.0, 20_000.0));
    }
    assert!(falling(&contract::aerobic_ln_hr, 0.0, 80.0));
    assert!(falling(&contract::vigorous_ln_hr, 0.0, 1.0));
    assert!(falling(&contract::sleep_ln_hr, 4.0, 10.0));
    // 力量是 J 形：约 40 分钟最低，再多往回走，但不会比不练更差。
    let strength = contract::strength_ln_hr;
    assert!(falling(&strength, 0.0, 40.0));
    assert!(falling(&|x| strength(140.0 - x), 0.0, 100.0));
    assert_eq!(strength(300.0), 0.0);
    assert!(contract::vo2max_slope() < 0.0 && contract::resting_hr_slope() > 0.0);

    // 过 60 岁生日那天不跳。
    let around = |age: f64| {
        contract::steps_ln_hr(4000.0, age)
            - contract::steps_ln_hr(contract::steps_typical(age), age)
    };
    assert!((around(59.99) - around(60.01)).abs() < 0.01);
}

#[test]
fn case_09_the_total_never_jumps_while_one_face_is_swept() {
    type Change = fn(&mut Observations, f64);
    let sweeps: [(&str, f64, f64, Change); 6] = [
        ("sleep", 200.0, 640.0, |o, x| {
            o.days.values_mut().for_each(|d| d.sleep_minutes = Some(x));
        }),
        ("steps", 0.0, 20_000.0, |o, x| {
            o.days.values_mut().for_each(|d| d.steps = Some(x));
        }),
        ("vigorous", 0.0, 60.0, |o, x| {
            o.days
                .values_mut()
                .for_each(|d| d.vigorous_minutes = Some(x));
        }),
        ("strength", 0.0, 60.0, |o, x| {
            o.strength = o.days.keys().map(|date| (*date, x)).collect();
        }),
        ("vo2max", 15.0, 75.0, |o, x| o.vo2max[0].1 = x),
        ("resting_hr", 38.0, 110.0, |o, x| {
            o.days.values_mut().for_each(|d| d.resting_hr = Some(x));
        }),
    ];
    for (name, from, to, change) in sweeps {
        let mut last: Option<f64> = None;
        for step in 0..=200 {
            let mut person = typical_person();
            change(&mut person, from + (to - from) * f64::from(step) / 200.0);
            let now = difference(&run(&person));
            if let Some(last) = last {
                assert!((now - last).abs() < 0.3, "{name} 第 {step} 格跳了");
            }
            last = Some(now);
        }
    }
}

#[test]
fn case_10_the_six_faces_add_up_to_the_total_even_when_it_is_capped() {
    let add_up = |report: &BodyAgeReport| {
        let faces: f64 = report.factors.iter().filter_map(|f| f.years).sum();
        assert!((faces - difference(report)).abs() < 1e-9);
        for face in &report.factors {
            let parts: f64 = face.parts.iter().filter_map(|p| p.years).sum();
            assert!((parts - face.years.unwrap_or(0.0)).abs() < 1e-9);
        }
        let gap = report.estimated_age.unwrap() - report.actual_age.unwrap();
        assert!((gap - difference(report)).abs() < 1e-9);
    };
    let mut fit = typical_person();
    for observed in fit.days.values_mut() {
        observed.steps = Some(9000.0);
        observed.vigorous_minutes = Some(4.0);
        observed.moderate_minutes = Some(25.0);
        observed.resting_hr = Some(56.0);
        observed.sleep_minutes = Some(450.0);
    }
    fit.strength = (0..26)
        .map(|week| (monday() - Duration::days(179 - week * 7), 20.0))
        .collect();
    let report = run(&fit);
    assert!(difference(&report) < 0.0 && !report.capped);
    add_up(&report);

    fit.vo2max[0].1 = 66.0;
    for observed in fit.days.values_mut() {
        observed.vigorous_minutes = Some(30.0);
        observed.resting_hr = Some(45.0);
    }
    let report = run(&fit);
    assert!(report.capped);
    let floor = contract::L_MIN / contract::GOMPERTZ_B;
    assert!((difference(&report) - floor).abs() < 1e-9);
    add_up(&report);
}

/* 其余约定 */

#[test]
fn an_excluded_face_leaves_the_total_and_lowers_completeness() {
    let mut person = typical_person();
    for observed in person.days.values_mut() {
        observed.steps = Some(2500.0);
    }
    let with = run(&person);
    let mut settings = settings();
    settings.excluded = vec![Factor::Steps];
    let without = evaluate(&person, &settings, monday());
    assert!(difference(&with) > 1.0 && difference(&without).abs() < 0.05);
    assert_eq!(face(&without, Factor::Steps).status, FactorStatus::Excluded);
    assert!(without.completeness < with.completeness);
}

#[test]
fn nothing_is_estimated_without_a_profile_or_outside_the_studied_ages() {
    let person = typical_person();
    let blank = evaluate(&person, &BodyAgeSettings::default(), monday());
    assert_eq!(blank.status, BodyAgeStatus::NeedsProfile);
    assert_eq!((blank.actual_age, blank.estimated_age), (None, None));
    assert_eq!(face(&blank, Factor::Steps).days_used, 180);
    assert_eq!(face(&blank, Factor::Steps).parts[0].typical, None);

    for birth in ["2010-01", "1940-01"] {
        let mut settings = settings();
        settings.birth_month = Some(birth.into());
        let report = evaluate(&person, &settings, monday());
        assert_eq!(report.status, BodyAgeStatus::AgeOutOfRange);
        assert_eq!(report.estimated_age, None);
        assert!(report.factors.iter().all(|f| f.years.is_none()));
    }
}

#[test]
fn the_recent_trend_names_what_moved_most() {
    let mut person = typical_person();
    for back in 1..=30 {
        let date = monday() - Duration::days(back);
        person.days.get_mut(&date).unwrap().steps = Some(4000.0);
    }
    let recent = run(&person).recent.unwrap();
    assert!(recent.difference_years > 0.5);
    assert_eq!(recent.movers[0].0, Factor::Steps);

    let mut settings = settings();
    settings.window_days = 30;
    assert!(evaluate(&person, &settings, monday()).recent.is_none());
}

#[test]
fn the_number_moves_on_mondays_or_when_recalculated() {
    let thursday = day("2026-07-09");
    assert_eq!(as_of(thursday, None), monday());
    assert_eq!(as_of(monday(), None), monday());
    assert_eq!(as_of(thursday, Some(day("2026-07-08"))), day("2026-07-08"));
    // 上周点的重算，到这周一就过期了。
    assert_eq!(as_of(thursday, Some(day("2026-07-03"))), monday());
    assert_eq!(as_of(thursday, Some(day("2026-08-01"))), monday());
}

#[test]
fn the_range_covers_the_estimate_and_widens_away_from_typical() {
    let mut person = typical_person();
    let near = run(&person).range.unwrap();
    for observed in person.days.values_mut() {
        observed.steps = Some(3000.0);
    }
    let report = run(&person);
    let far = report.range.unwrap();
    let estimated = report.estimated_age.unwrap();
    assert!(far.0 < estimated && estimated < far.1);
    assert!(far.1 - far.0 > near.1 - near.0);
}

mod blood {
    use super::super::phenoage::*;

    fn labs() -> LabValues {
        LabValues {
            albumin_g_l: 45.0,
            creatinine_umol_l: 80.0,
            glucose_mmol_l: 5.0,
            crp_mg_l: 1.0,
            lymphocyte_pct: 32.0,
            mcv_fl: 90.0,
            rdw_pct: 13.0,
            alp_u_l: 65.0,
            wbc_10e9_l: 6.0,
        }
    }

    #[test]
    fn matches_the_published_formula_step_by_step() {
        let xb: f64 =
            -19.907 - 0.0336 * 45.0 + 0.0095 * 80.0 + 0.1953 * 5.0 + 0.0954 * 0.1_f64.ln()
                - 0.0120 * 32.0
                + 0.0268 * 90.0
                + 0.3306 * 13.0
                + 0.00188 * 65.0
                + 0.0554 * 6.0
                + 0.0804 * 40.0;
        let mortality = 1.0 - (-1.51714 * xb.exp() / 0.0076927).exp();
        let expected = 141.50225 + (-0.00553 * (1.0 - mortality).ln()).ln() / 0.090165;
        let result = phenoage(&labs(), 40.0).unwrap();
        assert!((result - expected).abs() < 0.001);
        assert!((25.0..45.0).contains(&result));
    }

    #[test]
    fn rejects_wrong_units_and_ages_outside_the_study() {
        let mut wrong = labs();
        wrong.albumin_g_l = 4.5; // g/dL
        assert_eq!(phenoage(&wrong, 40.0), None);
        let mut wrong = labs();
        wrong.glucose_mmol_l = 90.0; // mg/dL
        assert_eq!(phenoage(&wrong, 40.0), None);
        assert_eq!(phenoage(&labs(), 18.0), None);
        assert_eq!(phenoage(&labs(), 90.0), None);
    }

    #[test]
    fn inflammation_adds_years_and_a_zero_reading_is_the_detection_limit() {
        let mut high = labs();
        high.crp_mg_l = 10.0;
        assert!(phenoage(&high, 40.0) > phenoage(&labs(), 40.0));
        let mut zero = labs();
        zero.crp_mg_l = 0.0;
        assert!(phenoage(&zero, 40.0).unwrap().is_finite());
    }
}

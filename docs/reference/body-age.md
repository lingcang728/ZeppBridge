# Body Age and blood-test age: method, sources and limits

[中文](body-age.zh-CN.md)

The Body Age takes six habits (sleep, steps, aerobic activity, strength training, VO₂max and resting heart rate) and converts them to a matching age using published population studies. It answers one question: according to those studies, do your habits look younger or older than is typical for your age? It is not a diagnosis, it does not predict lifespan, and it does not replace a check-up.

The code is in `src-tauri/crates/core/src/insight/body_age/`; every number lives in `contract.rs`.

## How it is calculated

1. Each item is compared with the **typical value for people your age**: ℓ = ln HR(you) − ln HR(typical). A typical person scores 0 everywhere, so their estimated age equals their actual age.
2. ℓ is multiplied by an overlap factor k (so the same thing is not counted twice) and by data coverage c (less data pulls the result towards 0). The six factors are added up and limited to ln 0.4 … ln 2.5.
3. The sum is divided by the Gompertz slope b = 0.090165 to give years: estimated age = actual age + L / b.

The years on the six factors add up to the total difference exactly. When the limit applies, every factor shrinks by the same proportion.

- **Window**: 180 days by default, or 30 or 90. The number moves once a week, on Monday; recalculating by hand counts from that day until the next Monday. Today is not included because it is not over.
- **Valid day**: at least 10 hours of the day have heart-rate samples. Days with the watch on and few steps count like any other.
- **Coverage**: valid days ÷ half the window, at most 1. Fewer than 14 days and the item is not counted. VO₂max goes by age of the reading instead: full weight for 90 days, then falling linearly to 0 at day 180.
- **Completeness**: average coverage, weighted by how much each face could move the result. 85% and above is high, 60–85% medium, lower is low.
- **No number is given** when completeness is under 40%, fewer than 3 factors can be counted, the age is outside 20–79, or birth month and sex are not filled in. The report then lists what each factor is missing and how many days it still needs.
- **Missing stays missing**: never replaced by 0 or by an average. Strength training counts only after the user confirms that all of it gets recorded; otherwise no record does not mean no training.

## The study behind each face

| Face | Your reading | Curve | Population and measurement | Typical for your age | k |
|---|---|---|---|---|---|
| Sleep | Median main-sleep duration | Windred 2024, quintile medians 5.54 / 6.34 / 6.82 / 7.28 / 7.94 h → HR 1 / 0.88 / 0.90 / 0.84 / 0.84 (the middle two merged to 0.89) | 60,977 UK Biobank members, one week of wrist accelerometry; adjusted for regularity and physical activity | Median of the same cohort, 6.82 h | 1 |
| Steps | Mean steps on valid days | Paluch 2022, separate curves under and over 60 (points read from figure 3), blended linearly from 55 to 65 | 15 cohorts, 47,471 people, device-counted | Medians of the same people: 7,803 / 5,649 | 0.5 (assumed) |
| Aerobic, volume | MET-hours per week: middle heart-rate zone at 3 MET, high zone at 6 MET | Arem 2015: 0 / 0.1–7.5 / 7.5–15 / 15–22.5 / 22.5–40 → HR 1 / 0.80 / 0.69 / 0.63 / 0.61, flat after that | 661,137 people, self-reported leisure activity | Median of the same cohort, about 11–13 | 0.5 (assumed) |
| Aerobic, vigorous share | Share of minutes in the high zone (scaled down below 150 minutes a week) | Gebel 2015: none / under 30% / 30% and over → HR 1 / 0.91 / 0.87 | 204,542 Australians aged 45–75, adjusted for total activity | 0 (about 70% of the Arem cohort did none) | 1 |
| Strength | Strength minutes per week | Momma 2022, J-shaped: lowest near 40 minutes (HR 0.83), back to 1 near 140; not extrapolated further | 16 cohort studies, adjusted for aerobic activity | 0 (Bennie 2018: 57.8% of US adults do none) | 1 |
| VO₂max | Latest reading | Kodama 2009: RR 0.87 (0.84–0.90) per +3.5 ml/kg/min | 33 studies, 102,980 healthy adults | FRIEND 2015 (7,783 treadmill tests), median by age and sex; readings are held within the 5th–95th percentile | 0.75 (assumed) |
| Resting heart rate | Median of valid days, held within 45–100 | Zhang 2016: RR 1.09 (1.07–1.12) per +10 bpm | 46 studies, 1,246,203 people | Quer 2020: 92,457 Fitbit users by age and sex (points read from figure 3A) | 0.75 (Jensen 2013) |

The slope b comes from the supplement to Levine 2018.

The **estimated range** is converted from the 95% confidence intervals of those studies. Aerobic adds half its effect as extra uncertainty (the study is self-reported, the watch uses heart-rate zones), and VO₂max adds a watch estimation error of ±3.5 ml/kg/min. Error in the model itself is not included, so the range is on the narrow side.

## Assumptions of our own

- Steps and aerobic volume each use k = 0.5: they measure much of the same activity, and we found no citable study adjusting one for the other.
- VO₂max uses k = 0.75, also without a published figure.
- Resting heart rate uses k = 0.75: in Jensen 2013 the effect shrank to 0.67–0.85 of its size once fitness was adjusted for.
- The two step curves are blended between 55 and 65 so the number does not jump on a birthday.

## Left out

- **Sleep regularity (SRI)** is calculated for reference but does not change the age. The cut-offs in Windred 2024 come from the GGIR accelerometer algorithm, and we found no evidence that they transfer to watch sleep detection.
- **Body fat and lean mass**: scales are imprecise, and the available studies use other populations and measures.
- **The step curve in Ding 2025** has no results by age and was used as a cross-check only.

## Limits

- These are observational studies. They describe associations in populations, not how many years a change would take off.
- The aerobic and strength studies are self-reported, and many step studies wore the device on the waist, so they are not fully comparable with a watch.
- After correction for publication bias Zhang 2016 falls to 1.04, so the resting heart rate face may be too strong.
- The typical value for strength is 0, which makes people who train regularly come out slightly younger overall.
- Medication such as beta blockers, pregnancy and illness change the readings and are not part of the calculation.

## Blood-test age (PhenoAge)

This is a different method from the Body Age. The two are calculated and shown separately; do not add or average them. Formula and coefficients are from table 1 and supplement 1 of Levine 2018 (NHANES III, ages 20–84, fasting), cross-checked against the BioAge implementation. Two coefficients are misprinted in the body of Liu 2018 (glucose 0.0195, RDW 0.3356); the corrected 0.1953 and 0.3306 are used here.

| Item | Unit | Coefficient |
|---|---|---|
| Albumin | g/L | −0.0336 |
| Creatinine | µmol/L | 0.0095 |
| Glucose | mmol/L | 0.1953 |
| ln(C-reactive protein) | mg/dL (entered in mg/L and converted) | 0.0954 |
| Lymphocytes | % | −0.0120 |
| Mean corpuscular volume | fL | 0.0268 |
| Red cell distribution width | % | 0.3306 |
| Alkaline phosphatase | U/L | 0.00188 |
| White blood cells | 10³/µL (= 10⁹/L) | 0.0554 |
| Actual age at the blood draw | years | 0.0804 |
| Intercept | | −19.907 |

C-reactive protein below 0.1 mg/L counts as 0.1. It rises for weeks after an infection or injury, which makes the result older.

## Where the data is kept

Birth month, sex, window, excluded factors and blood tests are stored only on this computer, in the tables `body_age_settings` and `body_age_labs`. They are part of "Take everything of mine" and are never uploaded. `get_body_age` and `analyze age` return the age but not the birth month.

## References

- Levine ME et al., Aging 2018. doi:10.18632/aging.101414
- Liu Z et al., PLOS Medicine 2018, and the 2019 correction (PMC6388911)
- Windred DP et al., Sleep 2024 (PMC10782501)
- Paluch AE et al., Lancet Public Health 2022 (PMC9289978)
- Arem H et al., JAMA Internal Medicine 2015 (PMC4451435)
- Gebel K et al., JAMA Internal Medicine 2015. doi:10.1001/jamainternmed.2015.0541
- Momma H et al., British Journal of Sports Medicine 2022 (PMC9209691)
- Bennie JA et al., American Journal of Preventive Medicine 2018. doi:10.1016/j.amepre.2018.07.022
- Kodama S et al., JAMA 2009. doi:10.1001/jama.2009.681
- Kaminsky LA et al. (FRIEND), Mayo Clinic Proceedings 2015 (PMC4919021)
- Zhang D et al., CMAJ 2016 (PMC4754196)
- Quer G et al., PLOS ONE 2020 (PMC7001906)
- Jensen MT et al., Heart 2013 (PMC3664385)

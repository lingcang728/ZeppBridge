/**
 * 演示里的年龄魔方（`body_age_*`、`blood_test_*`）：读数从演示数据推出来，换算口径和 core 的 `insight::body_age`
 * 一致，曲线只留演示用得到的那几张。设置和血检存在内存里，刷新就没了。体检数值全是虚构的。
 */
import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import type {
  AgeFactor, AgeFactorPart, AgeFactorReport, AgeFactorStatus, AgePartKey, BloodTest, BodyAgeOverview, BodyAgeReport, BodyAgeSettings, LabValues,
} from '../types/bodyAge';
import { at, clamp, dayKey, round } from './rng';

const B = 0.090165;
type Nodes = ReadonlyArray<readonly [number, number]>;
const lnAt = (nodes: Nodes, x: number): number => {
  const next = nodes.findIndex((node) => node[0] >= x);
  if (next === 0) return Math.log(nodes[0]![1]);
  if (next < 0) return Math.log(nodes[nodes.length - 1]![1]);
  const [a, b] = [nodes[next - 1]!, nodes[next]!];
  return Math.log(a[1]) + (Math.log(b[1]) - Math.log(a[1])) * (x - a[0]) / (b[0] - a[0]);
};
const SLEEP: Nodes = [[5.54, 1], [6.34, 0.89], [6.82, 0.89], [7.28, 0.84], [7.94, 0.84]];
const STEPS: Nodes = [[1500, 2.283], [2000, 2.037], [3000, 1.617], [4000, 1.284], [5000, 1.016], [6000, 0.803], [7000, 0.653], [8000, 0.565], [9000, 0.541]];
const AEROBIC: Nodes = [[0, 1], [3.75, 0.8], [11.25, 0.69], [18.75, 0.63], [31.25, 0.61]];
const VIGOROUS: Nodes = [[0, 1], [15, 0.91], [30, 0.87]];
const STRENGTH: Nodes = [[0, 1], [15, 0.915], [30, 0.85], [40, 0.83], [86, 0.855], [110, 0.91], [140, 1]];
/** 三十来岁的同龄典型值：[最大摄氧量, 静息心率]。 */
const NORMS = { male: [42.4, 64], female: [30.2, 67.5], unspecified: [36.3, 65.7] } as const;

interface Reading { part: AgePartKey; unit: string; value: number; typical: number; k: number; domain: [number, number]; ln: (x: number) => number }

const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

const estimate = (data: DemoData, settings: BodyAgeSettings, end: Date, window: number, lately = { steps: 1, sleep: 0 }) => {
  const from = dayKey(at(end, -window));
  const to = dayKey(end);
  const inWindow = (date: string) => date >= from && date < to;
  const series = (name: string) => (data.metrics[name] ?? []).filter((point) => inWindow(point.date) && point.value !== null).map((point) => point.value!);
  const nights = data.sleeps.filter((night) => inWindow(dayKey(new Date(night.end_time)))).map((night) => (night.duration_minutes ?? 0) / 60);
  const lifts = data.workouts.filter((workout) => workout.effective_type === 'strength' && inWindow(dayKey(new Date(workout.start_time))));
  const liftMinutes = lifts.reduce((sum, workout) => sum + (workout.moving_seconds ?? (Date.parse(workout.end_time) - Date.parse(workout.start_time)) / 1000) / 60, 0);
  const steps = series('steps');
  const pai = series('pai_daily');
  const vo2 = series('vo2max').at(-1) ?? 0;
  const norm = NORMS[settings.sex ?? 'unspecified'];
  // 心率区间分钟：演示数据里没有，按每天的 PAI 估出一周有多少中等、多少高强度。
  const [moderate, vigorous] = [average(pai) * 11, average(pai) * 3.4];
  const volume = (moderate * 3 + vigorous * 6) / 60;
  const share = 100 * vigorous / Math.max(1, moderate + vigorous) * Math.min(1, (moderate + vigorous) / 150);
  const linear = (slope: number) => (x: number) => slope * x;
  const readings: Record<AgeFactor, { days: number; list: Reading[] }> = {
    sleep: { days: nights.length, list: [{ part: 'sleep_duration', unit: 'h', value: median(nights) + lately.sleep, typical: 6.82, k: 1, domain: [4.5, 9], ln: (x) => lnAt(SLEEP, x) }] },
    steps: { days: steps.length, list: [{ part: 'daily_steps', unit: 'steps', value: average(steps) * lately.steps, typical: 7803, k: 0.5, domain: [1500, 15000], ln: (x) => lnAt(STEPS, x) }] },
    aerobic: {
      days: pai.length,
      list: [
        { part: 'aerobic_volume', unit: 'MET-h/week', value: volume, typical: 11.4, k: 0.5, domain: [0, 40], ln: (x) => lnAt(AEROBIC, x) },
        { part: 'vigorous_share', unit: '%', value: share, typical: 0, k: 1, domain: [0, 50], ln: (x) => lnAt(VIGOROUS, x) },
      ],
    },
    strength: { days: steps.length, list: [{ part: 'strength_minutes', unit: 'min/week', value: liftMinutes / window * 7, typical: 0, k: 1, domain: [0, 180], ln: (x) => lnAt(STRENGTH, x) }] },
    vo2max: { days: series('vo2max').length, list: [{ part: 'vo2max', unit: 'ml/kg/min', value: vo2, typical: norm[0], k: 0.75, domain: [27, 60], ln: linear(Math.log(0.87) / 3.5) }] },
    resting_hr: { days: series('resting_hr').length, list: [{ part: 'resting_hr', unit: 'bpm', value: median(series('resting_hr')), typical: norm[1], k: 0.75, domain: [45, 100], ln: linear(Math.log(1.09) / 10) }] },
  };
  const profile = Boolean(settings.birthMonth && settings.sex);
  const full = Math.max(14, Math.ceil(window / 2));
  const statusOf = (factor: AgeFactor, days: number): AgeFactorStatus => {
    if (settings.excluded.includes(factor)) return 'excluded';
    if (factor === 'strength' && settings.strengthConfirmed !== true) return 'unconfirmed';
    return days === 0 ? 'no_data' : days < 14 ? 'too_few_days' : 'counted';
  };
  const statuses = (Object.keys(readings) as AgeFactor[]).map((factor) => ({ factor, status: statusOf(factor, readings[factor].days) }));
  const ready = profile && statuses.filter((one) => one.status === 'counted').length >= 3;
  const yearsOf = (reading: Reading, x: number) => reading.k * (reading.ln(x) - reading.ln(reading.typical)) / B;
  const weightOf = (reading: Reading) => Math.max(...Array.from({ length: 41 }, (_, i) => Math.abs(yearsOf(reading, reading.domain[0] + (reading.domain[1] - reading.domain[0]) * i / 40))));
  let have = 0;
  let possible = 0;
  const factors = statuses.map(({ factor, status }): AgeFactorReport => {
    const { days, list } = readings[factor];
    const coverage = status === 'counted' ? (factor === 'vo2max' ? 1 : Math.min(1, days / full)) : 0;
    const weight = list.reduce((sum, reading) => sum + weightOf(reading), 0);
    possible += weight;
    have += weight * coverage;
    const counts = ready && status === 'counted';
    const parts = list.map((reading): AgeFactorPart => ({
      part: reading.part, value: reading.value, typical: profile ? reading.typical : null, unit: reading.unit,
      years: counts ? coverage * yearsOf(reading, reading.value) : null,
    }));
    const [low, high] = list[0]!.domain;
    return {
      factor, status, parts, coverage, daysUsed: days,
      years: counts ? parts.reduce((sum, part) => sum + part.years!, 0) : null,
      daysFull: factor === 'vo2max' ? 0 : full,
      daysNeeded: Math.max(0, 14 - days),
      lastDate: dayKey(at(end, -1)),
      curve: profile ? Array.from({ length: 28 }, (_, i): [number, number] => {
        const x = low + (high - low) * i / 27;
        return [x, yearsOf(list[0]!, x)];
      }) : [],
    };
  });
  return { ready, profile, factors, completeness: have / possible, delta: clamp(factors.reduce((sum, one) => sum + (one.years ?? 0), 0), -10.2, 10.2) };
};

/** 出生年月 → 年龄；生日按当月 15 日算。 */
const ageOn = (birthMonth: string, on: Date) => (on.getTime() - new Date(`${birthMonth}-15T00:00:00`).getTime()) / 86_400_000 / 365.2425;

const buildReport = (data: DemoData, settings: BodyAgeSettings, end: Date): BodyAgeReport => {
  const main = estimate(data, settings, end, settings.windowDays);
  const age = settings.birthMonth ? ageOn(settings.birthMonth, end) : null;
  const inRange = age === null || (age >= 20 && age < 80);
  const status = !main.profile ? 'needs_profile' : !inRange ? 'age_out_of_range' : main.ready ? 'ready' : 'not_enough_data';
  const ready = status === 'ready';
  // 演示数据每天都差不多，看不出趋势：最近 30 天算作多走一点、少睡一点。
  const recent = ready && settings.windowDays > 30 ? estimate(data, settings, end, 30, { steps: 1.22, sleep: -0.5 }) : null;
  return {
    modelVersion: 'demo', status, asOf: dayKey(end), windowDays: settings.windowDays,
    windowStart: dayKey(at(end, -settings.windowDays)), windowEnd: dayKey(at(end, -1)),
    settings, actualAge: age, capped: false,
    estimatedAge: ready ? age! + main.delta : null,
    differenceYears: ready ? main.delta : null,
    range: ready ? [age! + main.delta - 2.1, age! + main.delta + 2.1] : null,
    completeness: main.completeness,
    completenessLevel: main.completeness >= 0.85 ? 'high' : main.completeness >= 0.6 ? 'medium' : 'low',
    factors: ready ? main.factors : main.factors.map((one) => ({ ...one, years: null, parts: one.parts.map((part) => ({ ...part, years: null })) })),
    recent: recent?.ready ? {
      windowDays: 30, estimatedAge: age! + recent.delta, differenceYears: recent.delta - main.delta,
      movers: recent.factors
        .map((one, index): [AgeFactor, number] => [one.factor, (one.years ?? 0) - (main.factors[index]!.years ?? 0)])
        .filter((one) => Math.abs(one[1]) >= 0.05).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2),
    } : null,
    sleepRegularity: { sri: 82, pairedDays: 160 },
  };
};

const bloodAge = (v: LabValues, age: number): number => {
  const xb = -19.907 - 0.0336 * v.albuminGL + 0.0095 * v.creatinineUmolL + 0.1953 * v.glucoseMmolL + 0.0954 * Math.log(Math.max(v.crpMgL, 0.1) / 10)
    - 0.012 * v.lymphocytePct + 0.0268 * v.mcvFl + 0.3306 * v.rdwPct + 0.00188 * v.alpUL + 0.0554 * v.wbc10e9L + 0.0804 * age;
  const hazard = Math.exp(xb) * (Math.exp(120 * 0.0076927) - 1) / 0.0076927;
  return 141.50225 + Math.log(0.00553 * hazard) / 0.090165;
};

export const createDemoAgeCube = (data: DemoData): Record<string, DemoHandler> => {
  let settings: BodyAgeSettings = {
    birthMonth: dayKey(at(data.now, -Math.round(35.4 * 365.25))).slice(0, 7), sex: 'male', windowDays: 180, excluded: [], strengthConfirmed: null,
  };
  let asOf = at(data.now, -((data.now.getDay() + 6) % 7));
  let nextId = 2;
  let tests: Array<Pick<BloodTest, 'id' | 'drawnOn' | 'values'>> = [{
    id: 1, drawnOn: dayKey(at(data.now, -74)),
    values: { albuminGL: 44, creatinineUmolL: 84, glucoseMmolL: 5.3, crpMgL: 1.4, lymphocytePct: 28, mcvFl: 91, rdwPct: 13.3, alpUL: 72, wbc10e9L: 6.4 },
  }];
  const withAges = (test: (typeof tests)[number]): BloodTest => {
    const age = settings.birthMonth ? ageOn(settings.birthMonth, new Date(`${test.drawnOn}T00:00:00`)) : null;
    return { ...test, actualAge: age, bloodAge: age !== null && age >= 20 && age < 85 ? round(bloodAge(test.values, age), 2) : null };
  };
  return {
    body_age_overview: (): BodyAgeOverview => ({
      report: buildReport(data, settings, asOf), settings, birthYearHint: settings.birthMonth ? null : data.now.getFullYear() - 35,
      bloodTests: [...tests].sort((a, b) => b.drawnOn.localeCompare(a.drawnOn)).map(withAges), paused: null,
    }),
    body_age_save_settings: (args) => {
      settings = { ...(args.settings as BodyAgeSettings) };
      asOf = at(data.now, 0);
      return null;
    },
    blood_test_save: (args) => {
      const drawnOn = String(args.drawnOn);
      tests = [...tests.filter((test) => test.drawnOn !== drawnOn), { id: nextId++, drawnOn, values: args.values as LabValues }];
      return null;
    },
    blood_test_delete: (args) => {
      const before = tests.length;
      tests = tests.filter((test) => test.id !== Number(args.id));
      return tests.length < before;
    },
  };
};

/**
 * 训练状态页的确定性生理信号纯函数：
 * - 长期有氧效率（EF = 每拍心跳跑出的米数，原始实测，不套黑盒天气校正公式）
 * - 温湿体感分桶（凉爽 / 适中 / 湿热，按温度与露点给散点着色）
 * - 急慢性负荷比（ACWR）突增 + HRV/RHR 偏离基线联合警醒
 * - 历史伤病区间投影到 ACWR 日期轴
 */
import { dewPointC } from './workoutSignals';
import type { MetricSeries, TrainingBalancePoint, Workout } from '../types';
import type { Injury } from '../types/logbook';

export type ThermalComfort = 'cool' | 'mild' | 'humidHot' | 'unknown';

export interface AerobicEfficiencyPoint {
  workoutId: string;
  date: string;
  timestamp: string;
  /** 原始实测有氧效率：米/每拍心跳（speed_mps * 60 / avg_hr）。 */
  ef: number;
  /** 截至当天前 28 天稳态跑的平滑中位数趋势。 */
  trend: number;
  paceSecPerKm: number;
  avgHr: number;
  distanceM: number;
  movingSeconds: number;
  tempC: number | null;
  humidityPct: number | null;
  dewPointC: number | null;
  comfort: ThermalComfort;
  title: string | null;
}

export interface AerobicEfficiencySeries {
  points: AerobicEfficiencyPoint[];
  latest: AerobicEfficiencyPoint | null;
  /** 最近 30 天中位数相对此前 30 天中位数的差值（m/beat）；样本不足为 null。 */
  delta30d: number | null;
}

export interface AcwrRiskSignal {
  level: 'warn' | 'high';
  date: string;
  acwr: number;
  hrvDeltaPct: number | null;
  rhrDeltaBpm: number | null;
}

export interface InjuryAxisMarker {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  /** 落在日期轴上的起止类目名（供 ECharts markArea / markLine 直接引用）。 */
  axisStart: string;
  axisEnd: string;
}

const RUN_TYPES = new Set(['running', 'run', 'treadmill', 'trail_running']);
const MIN_DISTANCE_M = 3000;
const MIN_DURATION_S = 1200;
const MIN_AVG_HR = 95;
const MAX_AVG_HR = 210;
const MIN_SPEED_MPS = 1.4;
const MAX_SPEED_MPS = 7.0;
const TREND_WINDOW_DAYS = 28;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** 按实测温度与露点判断温湿体感分桶：不改写任何效率数值，只用于散点着色区分季节。 */
export const classifyThermalComfort = (
  tempC?: number | null,
  humidityPct?: number | null,
): ThermalComfort => {
  if (tempC == null || !Number.isFinite(tempC)) return 'unknown';
  const dew = humidityPct != null && Number.isFinite(humidityPct)
    ? dewPointC(tempC, humidityPct)
    : null;
  if ((dew != null && dew >= 18) || tempC >= 26) return 'humidHot';
  if (tempC <= 15 && (dew == null || dew < 12)) return 'cool';
  return 'mild';
};

const localDateOf = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const dayDiff = (a: string, b: string): number =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/**
 * 从已加载的运动列表计算长期有氧效率（米/每拍）。
 * 先在完整历史里算 28 天滚动中位数趋势，再按 `rangeDays` 截断显示，避免短窗口缺少基线。
 */
export const buildAerobicEfficiency = (
  workouts: readonly Workout[],
  rangeDays: number,
  referenceDate?: string,
): AerobicEfficiencySeries => {
  const raw = workouts
    .flatMap((w) => {
      const kind = (w.effective_type || w.workout_type || '').toLowerCase();
      if (!RUN_TYPES.has(kind)) return [];
      const dist = w.distance_meters ?? 0;
      const secs = w.moving_seconds ?? 0;
      const hr = w.avg_hr ?? 0;
      if (dist < MIN_DISTANCE_M || secs < MIN_DURATION_S || hr < MIN_AVG_HR || hr > MAX_AVG_HR) return [];
      const speed = dist / secs;
      if (speed < MIN_SPEED_MPS || speed > MAX_SPEED_MPS) return [];
      const ef = round3((speed * 60) / hr);
      const weather = w.cloud_summary?.weather ?? null;
      const tempC = weather?.temperature_c ?? null;
      const humidityPct = weather?.humidity_pct ?? null;
      const dew = tempC != null && humidityPct != null ? dewPointC(tempC, humidityPct) : null;
      return [{
        workoutId: w.workout_id,
        date: localDateOf(w.start_time),
        timestamp: w.start_time,
        ef,
        trend: ef,
        paceSecPerKm: Math.round((secs / dist) * 1000),
        avgHr: Math.round(hr),
        distanceM: dist,
        movingSeconds: secs,
        tempC,
        humidityPct,
        dewPointC: dew,
        comfort: classifyThermalComfort(tempC, humidityPct),
        title: w.sport_title ?? w.custom_label ?? null,
      }];
    })
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  if (!raw.length) return { points: [], latest: null, delta30d: null };

  // 28 天向后滑动窗口中位数（对单次异常/高心率间歇稳健）
  for (let i = 0; i < raw.length; i += 1) {
    const currentDate = raw[i]!.date;
    const windowValues: number[] = [];
    for (let j = i; j >= 0; j -= 1) {
      if (dayDiff(currentDate, raw[j]!.date) > TREND_WINDOW_DAYS) break;
      windowValues.push(raw[j]!.ef);
    }
    raw[i]!.trend = round3(median(windowValues));
  }

  const end = referenceDate ?? raw[raw.length - 1]!.date;
  const shown = raw.filter((point) => dayDiff(end, point.date) <= rangeDays);
  const latest = shown[shown.length - 1] ?? null;

  // 近 30 天 vs 此前 30 天中位数差值（每边至少 3 次跑才报）
  const recent = raw.filter((p) => {
    const age = dayDiff(end, p.date);
    return age >= 0 && age <= 30;
  });
  const prior = raw.filter((p) => {
    const age = dayDiff(end, p.date);
    return age > 30 && age <= 60;
  });
  const delta30d = recent.length >= 3 && prior.length >= 3
    ? round3(median(recent.map((p) => p.ef)) - median(prior.map((p) => p.ef)))
    : null;

  return { points: shown, latest, delta30d };
};

const recentVsBaseline = (series: MetricSeries | null | undefined) => {
  const pts = (series?.points ?? []).filter((p) => Number.isFinite(p.value));
  if (pts.length < 10) return null;
  const recent = pts.slice(-3);
  const baseline = pts.slice(-31, -3);
  if (baseline.length < 7) return null;
  const recentMean = recent.reduce((s, p) => s + p.value, 0) / recent.length;
  const baseMedian = median(baseline.map((p) => p.value));
  if (!Number.isFinite(baseMedian) || baseMedian === 0) return null;
  return {
    delta: recentMean - baseMedian,
    deltaPct: ((recentMean - baseMedian) / baseMedian) * 100,
  };
};

/**
 * 急慢性负荷比突增联合 HRV / 静息心率基线检查：
 * - ACWR >= 1.50：直接高负荷提醒（high）
 * - ACWR >= 1.30 且近 3 天 HRV 低于个人 28 天中位 ≥ 6% 或 RHR 抬升 ≥ 3 bpm：联合预警（warn）
 */
export const detectAcwrRisk = (
  balance: readonly TrainingBalancePoint[],
  hrvSeries?: MetricSeries | null,
  rhrSeries?: MetricSeries | null,
): AcwrRiskSignal | null => {
  let latest: TrainingBalancePoint | null = null;
  for (let i = balance.length - 1; i >= 0; i -= 1) {
    if (typeof balance[i]!.acute_chronic_ratio === 'number' && Number.isFinite(balance[i]!.acute_chronic_ratio)) {
      latest = balance[i]!;
      break;
    }
  }
  if (!latest || latest.acute_chronic_ratio == null || latest.acute_chronic_ratio < 1.3) return null;

  const hrv = recentVsBaseline(hrvSeries);
  const rhr = recentVsBaseline(rhrSeries);
  const hrvDeltaPct = hrv ? Math.round(hrv.deltaPct) : null;
  const rhrDeltaBpm = rhr ? Math.round(rhr.delta * 10) / 10 : null;

  const hrvDropped = hrvDeltaPct != null && hrvDeltaPct <= -6;
  const rhrElevated = rhrDeltaBpm != null && rhrDeltaBpm >= 3;

  if (latest.acute_chronic_ratio >= 1.5) {
    return {
      level: 'high',
      date: latest.date,
      acwr: Math.round(latest.acute_chronic_ratio * 100) / 100,
      hrvDeltaPct: hrvDropped ? hrvDeltaPct : null,
      rhrDeltaBpm: rhrElevated ? rhrDeltaBpm : null,
    };
  }
  if (hrvDropped || rhrElevated) {
    return {
      level: 'warn',
      date: latest.date,
      acwr: Math.round(latest.acute_chronic_ratio * 100) / 100,
      hrvDeltaPct: hrvDropped ? hrvDeltaPct : null,
      rhrDeltaBpm: rhrElevated ? rhrDeltaBpm : null,
    };
  }
  return null;
};

/** 将伤病日期区间映射到 ACWR 类目 X 轴，落在当前范围外的自动忽略。 */
export const injurySpansInRange = (
  injuries: readonly Injury[],
  axisDates: readonly string[],
): InjuryAxisMarker[] => {
  if (axisDates.length < 2 || !injuries.length) return [];
  const first = axisDates[0]!;
  const last = axisDates[axisDates.length - 1]!;
  const clampDate = (target: string) => {
    if (target <= first) return first;
    if (target >= last) return last;
    return axisDates.find((d) => d >= target) ?? last;
  };
  return injuries.flatMap((injury) => {
    const end = injury.end_date ?? last;
    if (end < first || injury.start_date > last) return [];
    const axisStart = clampDate(injury.start_date);
    const axisEnd = clampDate(end);
    return [{
      id: injury.id,
      title: injury.title,
      startDate: injury.start_date,
      endDate: end,
      axisStart,
      axisEnd,
    }];
  });
};

/**
 * 跑步确定性生理信号与分段节奏纯函数库：
 * - 露点温度（Magnus-Tetens 公式，供天气悬停与 AI 湿热归因）
 * - 疑似光电步频锁（Cadence Lock）区间检测
 * - 稳态心率漂移（Pa:HR 解耦 %）与漂移拐点公里定位（剔除热身、暂停、疑似步频锁）
 * - 全跑步自适应节奏条（间歇快段与恢复 / 手动计圈 / 长距离 3–4 程或单公里）
 * - 供右上角「问 AI」消费的情境信号摘要
 */
import type {
  IntervalSummary,
  WorkoutLapRow,
  WorkoutPause,
  WorkoutSeriesSample,
  WorkoutSplitRow,
  WorkoutWeather,
} from '../types';

export interface TimeSpan {
  start: number;
  end: number;
}

export interface CadenceLockSpan extends TimeSpan {
  avgHr: number;
  avgCadence: number;
}

export interface SteadyDriftSignal {
  /** 稳态有氧解耦百分比（正数 = 心率相对配速上漂 / 效率下滑）。 */
  decouplingPct: number;
  /** 稳态前半段效率因子（m/beat）。 */
  firstHalfEf: number;
  /** 稳态后半段效率因子（m/beat）。 */
  secondHalfEf: number;
  /** 连续下滑起始公里（如第 8 公里起）；无明显连续拐点则为 null。 */
  onsetKm: number | null;
  /** 拐点公里起始毫秒时间戳（供心率图绘制淡竖虚线）。 */
  onsetTimeMs: number | null;
}

export interface RhythmStage {
  key: string;
  /** 极简范围标签（如 `1–4`、`5–8`，单公里如 `1`、`2`；间歇快段为空不写井号）。 */
  rangeLabel: string;
  /** 配速（秒/公里）。 */
  paceSecPerKm: number | null;
  /** 该程平均心率（非间歇）或快段均心率。 */
  avgHr: number | null;
  /** 仅间歇模式：紧随恢复段心率回落（bpm）。 */
  dropBpm: number | null;
  /** 悬停补充说明用的时长（秒）。 */
  movingSeconds: number;
  /** 精确时间区间（毫秒），供悬停/点击联动图表与轨迹。 */
  startMs: number;
  endMs: number;
  /** 仅间歇模式：紧随恢复段的时间区间与快段索引。 */
  repIndex?: number;
  recoverySpan?: TimeSpan | null;
  recoveryDetail?: { movingMs: number; peakHr: number; endHr: number; dropBpm: number } | null;
  /** 是否包含漂移拐点。 */
  hasDriftOnset?: boolean;
}

export interface RhythmModel {
  mode: 'intervals' | 'laps' | 'stages';
  items: RhythmStage[];
  /** 头部极简纯数字摘要：配速（秒/公里）与可选均心率或回落。 */
  avgPaceSecPerKm: number | null;
  avgDropBpm: number | null;
  avgHr: number | null;
}

export type WorkoutAskSignal =
  | { kind: 'drift'; pct: number; onsetKm: number | null; dewPointC: number | null }
  | { kind: 'cadenceLock'; count: number; startKm: number | null; endKm: number | null }
  | { kind: 'intervalFade'; slowdownPct: number };

const parseMs = (iso?: string | null): number => {
  if (!iso) return Number.NaN;
  return Date.parse(iso);
};

const inSpans = (t: number, spans: readonly TimeSpan[]): boolean =>
  spans.some((span) => t >= span.start && t <= span.end);

const toPauseSpans = (pauses: readonly WorkoutPause[]): TimeSpan[] =>
  pauses
    .map((p) => ({ start: parseMs(p.start_time), end: parseMs(p.end_time) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);

/** 标准 Magnus-Tetens 露点温度（°C）；输入不在合理范围返回 null。 */
export const dewPointC = (tempC?: number | null, humidityPct?: number | null): number | null => {
  if (tempC == null || humidityPct == null) return null;
  if (!Number.isFinite(tempC) || !Number.isFinite(humidityPct)) return null;
  if (tempC < -40 || tempC > 60 || humidityPct < 1 || humidityPct > 100) return null;
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(humidityPct / 100) + (a * tempC) / (b + tempC);
  const dp = (b * gamma) / (a - gamma);
  return Number.isFinite(dp) ? Math.round(dp * 10) / 10 : null;
};

/**
 * 检测疑似光学步频锁（Cadence Lock）：
 * 连续 ≥ 60 秒满足 `|hr − cadence| ≤ 5` 且 `hr ≥ 145`，并在进入该段前 30 秒内有明显阶跃（≥ 12 bpm）
 * 或开跑前 3 分钟即直接锁死在步频上，避免把正常的阈值跑（心率恰好接近步频）误判为异常。
 */
export const detectCadenceLock = (
  samples: readonly WorkoutSeriesSample[],
  pauses: readonly WorkoutPause[] = [],
): CadenceLockSpan[] => {
  if (samples.length < 8) return [];
  const pauseSpans = toPauseSpans(pauses);
  const pts = samples
    .map((s) => ({ t: parseMs(s.timestamp), hr: s.heart_rate ?? null, cad: s.cadence ?? null }))
    .filter((p): p is { t: number; hr: number; cad: number } =>
      Number.isFinite(p.t)
      && p.hr != null && p.hr >= 40 && p.hr <= 240
      && p.cad != null && p.cad >= 120 && p.cad <= 230
      && !inSpans(p.t, pauseSpans),
    );
  if (pts.length < 8) return [];
  const workoutStart = pts[0]!.t;

  const locked = pts.map((p) => p.hr >= 145 && Math.abs(p.hr - p.cad) <= 5);
  const spans: CadenceLockSpan[] = [];
  let i = 0;
  while (i < pts.length) {
    if (!locked[i]) { i += 1; continue; }
    let j = i;
    let misses = 0;
    while (j < pts.length) {
      if (locked[j]) {
        misses = 0;
      } else {
        misses += 1;
        if (misses > 1) break;
      }
      j += 1;
    }
    const endIdx = Math.max(i, j - misses - 1);
    const durationMs = pts[endIdx]!.t - pts[i]!.t;
    const slice = pts.slice(i, endIdx + 1);
    if (durationMs >= 60_000 && slice.length >= 6) {
      const avgHr = slice.reduce((sum, p) => sum + p.hr, 0) / slice.length;
      const avgCad = slice.reduce((sum, p) => sum + p.cad, 0) / slice.length;
      // 检查进入该段前 30 秒内是否有突跳，或开跑前 3 分钟即异常冲高并锁频。
      const before = pts.filter((p) => p.t >= pts[i]!.t - 35_000 && p.t < pts[i]!.t);
      const prevMedian = before.length
        ? [...before].sort((a, b) => a.hr - b.hr)[Math.floor(before.length / 2)]!.hr
        : null;
      const jumped = prevMedian != null && avgHr - prevMedian >= 12;
      const earlyLock = pts[i]!.t - workoutStart <= 180_000 && avgHr >= 158;
      if (jumped || earlyLock) {
        spans.push({
          start: pts[i]!.t,
          end: pts[endIdx]!.t,
          avgHr: Math.round(avgHr),
          avgCadence: Math.round(avgCad),
        });
      }
    }
    i = Math.max(i + 1, endIdx + 1);
  }
  return spans;
};

/**
 * 计算稳态心率漂移（Pa:HR %）与漂移拐点公里：
 * - 仅针对非间歇跑、时长 ≥ 25 分钟且有 ≥ 4 个完整公里；
 * - 跳过前段热身（前 10 分钟或前 15% 取较小值），并剔除暂停段与疑似步频锁段；
 * - 若整体稳态解耦 ≥ 4.5%，找出连续 ≥ 2 个完整公里效率较稳态前段基线下降 ≥ 5% 的起始公里作为拐点。
 */
export const analyzeSteadyDrift = (
  splits: readonly WorkoutSplitRow[],
  samples: readonly WorkoutSeriesSample[],
  pauses: readonly WorkoutPause[],
  cadenceLocks: readonly CadenceLockSpan[],
  isIntervalRun: boolean,
): SteadyDriftSignal | null => {
  if (isIntervalRun) return null;
  const fullSplits = splits.filter((s) => !s.partial && s.distance_m > 0);
  if (fullSplits.length < 4) return null;

  const excluded = [...toPauseSpans(pauses), ...cadenceLocks];
  const pts = samples
    .map((s) => ({ t: parseMs(s.timestamp), hr: s.heart_rate ?? null, speed: s.speed ?? null }))
    .filter((p): p is { t: number; hr: number; speed: number } =>
      Number.isFinite(p.t)
      && p.hr != null && p.hr >= 50 && p.hr <= 240
      && p.speed != null && p.speed >= 1.2
      && !inSpans(p.t, excluded),
    );
  if (pts.length < 20) return null;

  const t0 = pts[0]!.t;
  const t1 = pts[pts.length - 1]!.t;
  const totalMs = t1 - t0;
  if (totalMs < 25 * 60_000) return null;

  const warmupMs = Math.min(10 * 60_000, Math.round(totalMs * 0.15));
  const steadyStart = t0 + warmupMs;
  const steady = pts.filter((p) => p.t >= steadyStart);
  if (steady.length < 16) return null;

  const midTime = steadyStart + (t1 - steadyStart) / 2;
  const firstHalf = steady.filter((p) => p.t < midTime);
  const secondHalf = steady.filter((p) => p.t >= midTime);
  if (firstHalf.length < 8 || secondHalf.length < 8) return null;

  const efOf = (list: typeof steady) => {
    const avgSpeed = list.reduce((sum, p) => sum + p.speed, 0) / list.length;
    const avgHr = list.reduce((sum, p) => sum + p.hr, 0) / list.length;
    return avgHr > 0 ? (avgSpeed * 60) / avgHr : 0;
  };
  const firstHalfEf = efOf(firstHalf);
  const secondHalfEf = efOf(secondHalf);
  if (firstHalfEf <= 0 || secondHalfEf <= 0) return null;

  const decouplingPct = Math.round(((firstHalfEf - secondHalfEf) / firstHalfEf) * 1000) / 10;

  let onsetKm: number | null = null;
  let onsetTimeMs: number | null = null;
  if (decouplingPct >= 4.5) {
    const steadySplits = fullSplits
      .map((s) => {
        const start = parseMs(s.start_time);
        const end = parseMs(s.end_time);
        const moving = s.moving_seconds ?? s.duration_seconds;
        const speedMps = moving > 0 ? s.distance_m / moving : 0;
        const ef = s.avg_hr && s.avg_hr > 40 && speedMps > 0 ? (speedMps * 60) / s.avg_hr : null;
        return { index: s.index, start, end, ef };
      })
      .filter((s): s is { index: number; start: number; end: number; ef: number } =>
        Number.isFinite(s.start) && s.end > steadyStart && s.ef != null,
      );

    if (steadySplits.length >= 4) {
      const baseCount = Math.max(2, Math.floor(steadySplits.length / 3));
      const baseEfs = steadySplits.slice(0, baseCount).map((s) => s.ef).sort((a, b) => a - b);
      const baselineEf = baseEfs[Math.floor(baseEfs.length / 2)]!;
      for (let idx = baseCount; idx < steadySplits.length - 1; idx += 1) {
        const dropA = (baselineEf - steadySplits[idx]!.ef) / baselineEf;
        const dropB = (baselineEf - steadySplits[idx + 1]!.ef) / baselineEf;
        if (dropA >= 0.05 && dropB >= 0.05) {
          onsetKm = steadySplits[idx]!.index;
          onsetTimeMs = steadySplits[idx]!.start;
          break;
        }
      }
    }
  }

  return {
    decouplingPct,
    firstHalfEf: Math.round(firstHalfEf * 100) / 100,
    secondHalfEf: Math.round(secondHalfEf * 100) / 100,
    onsetKm,
    onsetTimeMs,
  };
};

/** 构造心率卡下方节奏条：仅间歇课显示快段与恢复；长距离/匀速跑直接与并排的「分段」卡双向联动，不重复塞条。 */
export const buildRhythmModel = (
  _splits: readonly WorkoutSplitRow[],
  laps: readonly WorkoutLapRow[],
  intervals: IntervalSummary | null | undefined,
  _onsetKm: number | null = null,
): RhythmModel | null => {
  if (!intervals?.reps?.length) return null;
  const lapByIndex = new Map(laps.map((lap) => [lap.index, lap]));
  const items: RhythmStage[] = intervals.reps.map((rep, idx) => {
    const workLap = lapByIndex.get(rep.lap_index);
    const recLap = rep.recovery ? lapByIndex.get(rep.recovery.lap_index) : undefined;
    const startMs = parseMs(workLap?.start_time);
    const endMs = parseMs(workLap?.end_time);
    const recStart = parseMs(recLap?.start_time);
    const recEnd = parseMs(recLap?.end_time);
    return {
      key: `rep-${rep.lap_index}`,
      rangeLabel: '',
      paceSecPerKm: rep.pace_s_per_km,
      avgHr: rep.avg_hr ?? null,
      dropBpm: rep.recovery?.drop_bpm ?? null,
      movingSeconds: rep.moving_ms / 1000,
      startMs: Number.isFinite(startMs) ? startMs : 0,
      endMs: Number.isFinite(endMs) ? endMs : 0,
      repIndex: idx,
      recoverySpan: Number.isFinite(recStart) && Number.isFinite(recEnd) && recEnd > recStart
        ? { start: recStart, end: recEnd }
        : null,
      recoveryDetail: rep.recovery
        ? {
            movingMs: rep.recovery.moving_ms,
            peakHr: rep.recovery.peak_hr,
            endHr: rep.recovery.end_hr,
            dropBpm: rep.recovery.drop_bpm,
          }
        : null,
    };
  });
  return {
    mode: 'intervals',
    items,
    avgPaceSecPerKm: intervals.fast_pace_s_per_km,
    avgDropBpm: intervals.recovery_drop_bpm ?? null,
    avgHr: intervals.fast_hr_bpm ?? null,
  };
};

/** 构造全页图表/分段/轨迹双向联动用的时间窗列表（间歇课优先按间歇段，其余按 1 公里分段）。 */
export const buildFocusTimeSpans = (
  splits: readonly WorkoutSplitRow[],
  laps: readonly WorkoutLapRow[],
  intervals: IntervalSummary | null | undefined,
): Array<{ key: string; start: number; end: number; secondary?: TimeSpan | null; repIndex?: number }> => {
  const rhythm = buildRhythmModel(splits, laps, intervals);
  if (rhythm) {
    return rhythm.items.map((item) => ({
      key: item.key,
      start: item.startMs,
      end: item.endMs,
      secondary: item.recoverySpan ?? null,
      repIndex: item.repIndex,
    }));
  }
  return splits
    .map((split) => ({
      key: `km-${split.index}`,
      start: parseMs(split.start_time),
      end: parseMs(split.end_time),
    }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
};

/** 汇总本场最值得优先发问的确定性信号，供右上角「问 AI」微亮并置顶第一问。 */
export const summarizeWorkoutSignal = (
  splits: readonly WorkoutSplitRow[],
  intervals: IntervalSummary | null | undefined,
  steadyDrift: SteadyDriftSignal | null,
  cadenceLocks: readonly CadenceLockSpan[],
  weather: WorkoutWeather | null | undefined,
): WorkoutAskSignal | null => {
  if (cadenceLocks.length > 0) {
    const first = cadenceLocks[0]!;
    const kmAt = (ms: number): number | null => {
      const hit = splits.find((s) => ms >= parseMs(s.start_time) && ms <= parseMs(s.end_time));
      return hit ? hit.index : null;
    };
    return {
      kind: 'cadenceLock',
      count: cadenceLocks.length,
      startKm: kmAt(first.start),
      endKm: kmAt(first.end),
    };
  }
  if (steadyDrift && steadyDrift.decouplingPct >= 5) {
    return {
      kind: 'drift',
      pct: steadyDrift.decouplingPct,
      onsetKm: steadyDrift.onsetKm,
      dewPointC: dewPointC(weather?.temperature_c, weather?.humidity_pct),
    };
  }
  if (intervals && intervals.reps.length >= 4) {
    const mid = Math.floor(intervals.reps.length / 2);
    const early = intervals.reps.slice(0, mid);
    const late = intervals.reps.slice(mid);
    const earlyPace = early.reduce((sum, r) => sum + r.pace_s_per_km, 0) / early.length;
    const latePace = late.reduce((sum, r) => sum + r.pace_s_per_km, 0) / late.length;
    const slowdownPct = Math.round(((latePace - earlyPace) / earlyPace) * 1000) / 10;
    if (slowdownPct >= 4) {
      return { kind: 'intervalFade', slowdownPct };
    }
  }
  return null;
};

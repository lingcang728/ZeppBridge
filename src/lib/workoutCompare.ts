/**
 * 同路线 / 任意两次同类有距离运动的「按距离进度叠图对比」纯函数库。
 * 只对齐客观实测采样（配速、心率、累计时间差与基础摘要），计算确定性差异结论，不做预测或伪校正。
 */
import { analyzeSteadyDrift, detectCadenceLock, dewPointC } from './workoutSignals';
import type { ChartPalette } from './echartsTheme';
import type { Workout, WorkoutSeries } from '../types';

export type CompareSportFamily = 'run' | 'ride' | 'walk' | 'other';

export interface CompareWorkoutSummary {
  workoutId: string;
  date: string;
  title: string | null;
  distanceM: number;
  movingSeconds: number;
  paceSecPerKm: number | null;
  avgHr: number | null;
  ef: number | null;
  driftPct: number | null;
  tempC: number | null;
  humidityPct: number | null;
  dewPointC: number | null;
  cadence: number | null;
}

export type CompareVerdictKind = 'moreEfficient' | 'harderEffort' | 'higherCost' | 'similar';

export interface CompareSegmentDivergence {
  /** 差异最明显的起止公里（1-based，如 4–6 表示第 4 至第 6 公里）。 */
  startKm: number;
  endKm: number;
  /** 该段平均心率差（A − B，bpm）。 */
  hrDeltaBpm: number;
  /** 该段平均配速差（A − B，秒/公里；负数表示 A 更快）。 */
  paceDeltaSecPerKm: number | null;
}

export interface CompareDiffSummary {
  /** 共同里程内的平均配速差（A − B，秒/公里；负数表示 A 更快）。 */
  sharedPaceDeltaSecPerKm: number | null;
  /** 共同里程内的平均心率差（A − B，bpm；负数表示 A 更低）。 */
  sharedHrDeltaBpm: number | null;
  /** 共同里程内的有氧效率差（A − B，m/beat；正数表示 A 效率更高）。 */
  efDelta: number | null;
  /** 气温差（A − B，°C）。 */
  tempDeltaC: number | null;
  /** 露点差（A − B，°C）。 */
  dewDeltaC: number | null;
  verdict: CompareVerdictKind;
  biggestDivergence: CompareSegmentDivergence | null;
}

export interface DistanceOverlayResult {
  sharedMeters: number;
  /** 横轴距离点（米）。 */
  distancesM: number[];
  hrA: Array<number | null>;
  hrB: Array<number | null>;
  /** 配速（秒/公里）。 */
  paceSecA: Array<number | null>;
  paceSecB: Array<number | null>;
  /** 海拔（米）。 */
  altitudeA: Array<number | null>;
  altitudeB: Array<number | null>;
  /** 步频（spm）。 */
  cadenceA: Array<number | null>;
  cadenceB: Array<number | null>;
  /** 累计用时差（秒）：A − B；负数代表 A 领先。 */
  deltaSec: Array<number | null>;
  summaryA: CompareWorkoutSummary;
  summaryB: CompareWorkoutSummary;
  diff: CompareDiffSummary;
}

const RUN_KINDS = new Set(['running', 'run', 'trail_running', 'treadmill']);
const RIDE_KINDS = new Set(['cycling', 'outdoor_cycling', 'indoor_cycling']);
const WALK_KINDS = new Set(['walking', 'hiking']);

export const sportFamily = (type?: string | null): CompareSportFamily => {
  const key = (type || '').toLowerCase();
  if (RUN_KINDS.has(key)) return 'run';
  if (RIDE_KINDS.has(key)) return 'ride';
  if (WALK_KINDS.has(key)) return 'walk';
  return 'other';
};

export const canCompareWorkouts = (a?: Workout | null, b?: Workout | null): boolean => {
  if (!a || !b || a.workout_id === b.workout_id) return false;
  const fa = sportFamily(a.effective_type || a.workout_type);
  const fb = sportFamily(b.effective_type || b.workout_type);
  if (fa === 'other' || fa !== fb) return false;
  return (a.distance_meters ?? 0) >= 500
    && (b.distance_meters ?? 0) >= 500
    && (a.moving_seconds ?? 0) >= 120
    && (b.moving_seconds ?? 0) >= 120;
};

interface DistancePoint {
  distM: number;
  elapsedSec: number;
  hr: number | null;
  paceSecPerKm: number | null;
  altitudeM: number | null;
  cadence: number | null;
}

const samplePaceSecPerKm = (speed?: number | null, paceMinPerKm?: number | null): number | null => {
  if (speed != null && Number.isFinite(speed) && speed >= 0.8 && speed <= 15) {
    return 1000 / speed;
  }
  if (paceMinPerKm != null && Number.isFinite(paceMinPerKm) && paceMinPerKm > 1 && paceMinPerKm < 25) {
    return paceMinPerKm * 60;
  }
  return null;
};

const extractDistanceTrack = (workout: Workout, series: WorkoutSeries | null): DistancePoint[] => {
  const totalDist = workout.distance_meters ?? 0;
  const totalSec = workout.moving_seconds ?? 0;
  if (totalDist <= 0) return [];

  const samples = (series?.samples ?? [])
    .map((s) => ({
      ms: Date.parse(s.timestamp),
      hr: s.heart_rate != null && Number.isFinite(s.heart_rate) && s.heart_rate >= 40 && s.heart_rate <= 230 ? s.heart_rate : null,
      speed: s.speed != null && Number.isFinite(s.speed) && s.speed >= 0.5 && s.speed <= 20 ? s.speed : null,
      pace: samplePaceSecPerKm(s.speed, s.pace),
      altitudeM: s.altitude_m != null && Number.isFinite(s.altitude_m) && s.altitude_m >= -500 && s.altitude_m <= 10_000 ? s.altitude_m : null,
      cadence: s.cadence != null && Number.isFinite(s.cadence) && s.cadence > 0 && s.cadence < 300 ? s.cadence : null,
    }))
    .filter((s) => Number.isFinite(s.ms))
    .sort((a, b) => a.ms - b.ms);

  if (samples.length >= 4) {
    const startMs = samples[0]!.ms;
    const rawCum: number[] = [0];
    const fallbackSpeed = totalSec > 0 ? totalDist / totalSec : 2.5;
    for (let i = 1; i < samples.length; i += 1) {
      const dt = Math.max(0, Math.min(60, (samples[i]!.ms - samples[i - 1]!.ms) / 1000));
      const v = samples[i]!.speed ?? samples[i - 1]!.speed ?? fallbackSpeed;
      rawCum.push(rawCum[i - 1]! + v * dt);
    }
    const rawTotal = rawCum[rawCum.length - 1] ?? 0;
    const scale = rawTotal > 100 ? totalDist / rawTotal : 0;
    const spanMs = Math.max(1000, samples[samples.length - 1]!.ms - startMs);
    return samples.map((s, i) => ({
      distM: scale > 0 ? rawCum[i]! * scale : ((s.ms - startMs) / spanMs) * totalDist,
      elapsedSec: (s.ms - startMs) / 1000,
      hr: s.hr,
      paceSecPerKm: s.pace,
      altitudeM: s.altitudeM,
      cadence: s.cadence,
    }));
  }

  // 回退：只有公里分段时按分段中点构造
  const splits = series?.splits ?? [];
  if (splits.length >= 2) {
    let cumD = 0;
    let cumT = 0;
    return splits.map((split) => {
      const d = split.distance_m > 0 ? split.distance_m : 1000;
      const t = split.moving_seconds ?? split.duration_seconds;
      cumD += d;
      cumT += t;
      return {
        distM: cumD - d / 2,
        elapsedSec: cumT - t / 2,
        hr: split.avg_hr ?? null,
        paceSecPerKm: split.pace_min_per_km != null ? split.pace_min_per_km * 60 : (t / d) * 1000,
        altitudeM: null,
        cadence: split.avg_cadence_spm ?? null,
      };
    });
  }

  return [];
};

const sampleAtDistance = (track: readonly DistancePoint[], targetDist: number, halfWindowM: number) => {
  if (!track.length) return { hr: null, pace: null, altitudeM: null, cadence: null, elapsed: null };
  let hrSum = 0;
  let hrN = 0;
  let paceSum = 0;
  let paceN = 0;
  let altSum = 0;
  let altN = 0;
  let cadSum = 0;
  let cadN = 0;
  let nearest: DistancePoint | null = null;
  let nearestDiff = Infinity;

  for (const pt of track) {
    const diff = Math.abs(pt.distM - targetDist);
    if (diff < nearestDiff) {
      nearestDiff = diff;
      nearest = pt;
    }
    if (diff <= halfWindowM) {
      if (pt.hr != null) { hrSum += pt.hr; hrN += 1; }
      if (pt.paceSecPerKm != null) { paceSum += pt.paceSecPerKm; paceN += 1; }
      if (pt.altitudeM != null) { altSum += pt.altitudeM; altN += 1; }
      if (pt.cadence != null) { cadSum += pt.cadence; cadN += 1; }
    }
  }

  const nearOk = nearest && nearestDiff <= halfWindowM * 2.5;
  return {
    hr: hrN > 0 ? Math.round(hrSum / hrN) : nearOk ? nearest!.hr : null,
    pace: paceN > 0 ? Math.round(paceSum / paceN) : nearOk ? (nearest!.paceSecPerKm != null ? Math.round(nearest!.paceSecPerKm) : null) : null,
    altitudeM: altN > 0 ? Math.round((altSum / altN) * 10) / 10 : nearOk ? nearest!.altitudeM : null,
    cadence: cadN > 0 ? Math.round(cadSum / cadN) : nearOk ? nearest!.cadence : null,
    elapsed: nearOk ? nearest!.elapsedSec : null,
  };
};

const summarize = (workout: Workout, series: WorkoutSeries | null): CompareWorkoutSummary => {
  const dist = workout.distance_meters ?? 0;
  const secs = workout.moving_seconds ?? 0;
  const avgHr = workout.avg_hr != null ? Math.round(workout.avg_hr) : null;
  const paceSecPerKm = dist > 0 && secs > 0 ? Math.round((secs / dist) * 1000) : null;
  const ef = dist > 0 && secs > 0 && avgHr && avgHr >= 80
    ? Math.round(((dist / secs) * 60 / avgHr) * 1000) / 1000
    : null;
  const locks = series ? detectCadenceLock(series.samples, series.pauses) : [];
  const drift = series
    ? analyzeSteadyDrift(series.splits, series.samples, series.pauses, locks, Boolean(series.intervals?.reps?.length))
    : null;
  const weather = workout.cloud_summary?.weather ?? null;
  const tempC = weather?.temperature_c ?? null;
  const humidityPct = weather?.humidity_pct ?? null;
  return {
    workoutId: workout.workout_id,
    date: workout.start_time,
    title: workout.sport_title ?? workout.custom_label ?? null,
    distanceM: dist,
    movingSeconds: secs,
    paceSecPerKm,
    avgHr,
    ef,
    driftPct: drift ? Math.round(drift.decouplingPct * 10) / 10 : null,
    tempC,
    humidityPct,
    dewPointC: tempC != null && humidityPct != null ? dewPointC(tempC, humidityPct) : null,
    cadence: workout.avg_cadence_spm != null ? Math.round(workout.avg_cadence_spm) : null,
  };
};

const meanOf = (values: readonly number[]): number | null =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

const computeDiffSummary = (
  sharedMeters: number,
  distancesM: readonly number[],
  hrA: ReadonlyArray<number | null>,
  hrB: ReadonlyArray<number | null>,
  paceSecA: ReadonlyArray<number | null>,
  paceSecB: ReadonlyArray<number | null>,
  summaryA: CompareWorkoutSummary,
  summaryB: CompareWorkoutSummary,
): CompareDiffSummary => {
  const hrPairsA: number[] = [];
  const hrPairsB: number[] = [];
  const pacePairsA: number[] = [];
  const pacePairsB: number[] = [];

  for (let i = 0; i < distancesM.length; i += 1) {
    if (hrA[i] != null && hrB[i] != null) {
      hrPairsA.push(hrA[i]!);
      hrPairsB.push(hrB[i]!);
    }
    if (paceSecA[i] != null && paceSecB[i] != null) {
      pacePairsA.push(paceSecA[i]!);
      pacePairsB.push(paceSecB[i]!);
    }
  }

  const meanHrA = meanOf(hrPairsA);
  const meanHrB = meanOf(hrPairsB);
  const meanPaceA = meanOf(pacePairsA);
  const meanPaceB = meanOf(pacePairsB);

  const sharedHrDeltaBpm = meanHrA != null && meanHrB != null
    ? Math.round(meanHrA - meanHrB)
    : summaryA.avgHr != null && summaryB.avgHr != null
      ? summaryA.avgHr - summaryB.avgHr
      : null;
  const sharedPaceDeltaSecPerKm = meanPaceA != null && meanPaceB != null
    ? Math.round(meanPaceA - meanPaceB)
    : summaryA.paceSecPerKm != null && summaryB.paceSecPerKm != null
      ? summaryA.paceSecPerKm - summaryB.paceSecPerKm
      : null;

  const efFrom = (paceSec: number | null, hr: number | null) =>
    paceSec != null && paceSec > 0 && hr != null && hr >= 80
      ? ((1000 / paceSec) * 60) / hr
      : null;
  const sharedEfA = efFrom(meanPaceA, meanHrA) ?? summaryA.ef;
  const sharedEfB = efFrom(meanPaceB, meanHrB) ?? summaryB.ef;
  const efDelta = sharedEfA != null && sharedEfB != null
    ? Math.round((sharedEfA - sharedEfB) * 100) / 100
    : null;

  const tempDeltaC = summaryA.tempC != null && summaryB.tempC != null
    ? Math.round(summaryA.tempC - summaryB.tempC)
    : null;
  const dewDeltaC = summaryA.dewPointC != null && summaryB.dewPointC != null
    ? Math.round(summaryA.dewPointC - summaryB.dewPointC)
    : null;

  let verdict: CompareVerdictKind = 'similar';
  const p = sharedPaceDeltaSecPerKm ?? 0;
  const h = sharedHrDeltaBpm ?? 0;
  const ef = efDelta ?? 0;
  if (ef >= 0.03 || (p <= -3 && h <= 1) || (Math.abs(p) <= 5 && h <= -4)) {
    verdict = 'moreEfficient';
  } else if (ef <= -0.03 || (p >= -2 && h >= 4) || (p >= 5 && h >= -1)) {
    verdict = 'higherCost';
  } else if (p <= -5 && h >= 3) {
    verdict = 'harderEffort';
  }

  // 共同里程 >= 2 km 时，按整公里切段找心率差异最集中的连续区段（阈值 >= 4 bpm）
  let biggestDivergence: CompareSegmentDivergence | null = null;
  const fullKms = Math.floor(sharedMeters / 1000);
  if (fullKms >= 2) {
    const kmStats: Array<{ km: number; hrDelta: number; paceDelta: number | null }> = [];
    for (let km = 1; km <= fullKms; km += 1) {
      const lo = (km - 1) * 1000;
      const hi = km * 1000;
      const hrs: number[] = [];
      const paces: number[] = [];
      for (let i = 0; i < distancesM.length; i += 1) {
        const d = distancesM[i]!;
        if (d < lo || d > hi) continue;
        if (hrA[i] != null && hrB[i] != null) hrs.push(hrA[i]! - hrB[i]!);
        if (paceSecA[i] != null && paceSecB[i] != null) paces.push(paceSecA[i]! - paceSecB[i]!);
      }
      const avgH = meanOf(hrs);
      if (avgH != null) {
        const avgP = meanOf(paces);
        kmStats.push({
          km,
          hrDelta: avgH,
          paceDelta: avgP != null ? Math.round(avgP) : null,
        });
      }
    }
    if (kmStats.length) {
      let peakIdx = 0;
      for (let i = 1; i < kmStats.length; i += 1) {
        if (Math.abs(kmStats[i]!.hrDelta) > Math.abs(kmStats[peakIdx]!.hrDelta)) peakIdx = i;
      }
      const peak = kmStats[peakIdx]!;
      if (Math.abs(peak.hrDelta) >= 4) {
        const sign = Math.sign(peak.hrDelta);
        let left = peakIdx;
        let right = peakIdx;
        while (left > 0 && Math.sign(kmStats[left - 1]!.hrDelta) === sign && Math.abs(kmStats[left - 1]!.hrDelta) >= 4) left -= 1;
        while (right < kmStats.length - 1 && Math.sign(kmStats[right + 1]!.hrDelta) === sign && Math.abs(kmStats[right + 1]!.hrDelta) >= 4) right += 1;
        // 避免全段几乎一致时标满整场（只标局部突出区段；若全段都差 >= 4 bpm 则聚焦差距最大那半程）
        if (left === 0 && right === kmStats.length - 1 && kmStats.length >= 4) {
          left = Math.max(0, peakIdx - 1);
          right = Math.min(kmStats.length - 1, peakIdx + 1);
        }
        const slice = kmStats.slice(left, right + 1);
        const avgHr = Math.round(slice.reduce((s, x) => s + x.hrDelta, 0) / slice.length);
        const paces = slice.map((x) => x.paceDelta).filter((x): x is number => x != null);
        biggestDivergence = {
          startKm: slice[0]!.km,
          endKm: slice[slice.length - 1]!.km,
          hrDeltaBpm: avgHr,
          paceDeltaSecPerKm: paces.length ? Math.round(paces.reduce((s, x) => s + x, 0) / paces.length) : null,
        };
      }
    }
  }

  return {
    sharedPaceDeltaSecPerKm,
    sharedHrDeltaBpm,
    efDelta,
    tempDeltaC,
    dewDeltaC,
    verdict,
    biggestDivergence,
  };
};

export const buildDistanceOverlay = (
  primary: Workout,
  primarySeries: WorkoutSeries | null,
  secondary: Workout,
  secondarySeries: WorkoutSeries | null,
  bucketCount = 80,
): DistanceOverlayResult => {
  const distA = primary.distance_meters ?? 0;
  const distB = secondary.distance_meters ?? 0;
  const sharedMeters = Math.max(0, Math.min(distA, distB));
  const trackA = extractDistanceTrack(primary, primarySeries);
  const trackB = extractDistanceTrack(secondary, secondarySeries);

  const count = Math.max(12, Math.min(140, bucketCount));
  const stepM = sharedMeters > 0 ? sharedMeters / (count - 1) : 0;
  const halfWindow = Math.max(75, stepM * 1.15);

  const distancesM: number[] = [];
  const hrA: Array<number | null> = [];
  const hrB: Array<number | null> = [];
  const paceSecA: Array<number | null> = [];
  const paceSecB: Array<number | null> = [];
  const altitudeA: Array<number | null> = [];
  const altitudeB: Array<number | null> = [];
  const cadenceA: Array<number | null> = [];
  const cadenceB: Array<number | null> = [];
  const deltaSec: Array<number | null> = [];

  if (sharedMeters > 0) {
    for (let i = 0; i < count; i += 1) {
      const d = Math.round(i * stepM);
      distancesM.push(d);
      const a = sampleAtDistance(trackA, d, halfWindow);
      const b = sampleAtDistance(trackB, d, halfWindow);
      hrA.push(a.hr);
      hrB.push(b.hr);
      paceSecA.push(a.pace);
      paceSecB.push(b.pace);
      altitudeA.push(a.altitudeM);
      altitudeB.push(b.altitudeM);
      cadenceA.push(a.cadence);
      cadenceB.push(b.cadence);
      deltaSec.push(a.elapsed != null && b.elapsed != null ? Math.round(a.elapsed - b.elapsed) : null);
    }
  }

  const summaryA = summarize(primary, primarySeries);
  const summaryB = summarize(secondary, secondarySeries);
  const diff = computeDiffSummary(sharedMeters, distancesM, hrA, hrB, paceSecA, paceSecB, summaryA, summaryB);

  return {
    sharedMeters,
    distancesM,
    hrA,
    hrB,
    paceSecA,
    paceSecB,
    altitudeA,
    altitudeB,
    cadenceA,
    cadenceB,
    deltaSec,
    summaryA,
    summaryB,
    diff,
  };
};

export type OverlayChartKind = 'hr' | 'pace' | 'altitude' | 'cadence';

export interface OverlayChartBuildOpts {
  kind: OverlayChartKind;
  overlay: DistanceOverlayResult;
  palette: ChartPalette;
  dateA: string;
  dateB: string;
  distUnitShort: string;
  formatDistAxis: (meters: number) => string;
  convertPace: (secPerKm: number) => number;
  formatPace: (secPerBigUnit: number) => string;
  paceUnit: string;
  convertElevation?: (meters: number) => number;
  elevationUnit?: string;
  deltaAhead: (sec: string) => string;
  deltaBehind: (sec: string) => string;
  divergenceLabel?: string | null;
}

const fmtSignedSec = (deltaSec: number) => {
  const abs = Math.abs(Math.round(deltaSec));
  const min = Math.floor(abs / 60);
  const sec = abs % 60;
  return min > 0 ? `${min}'${String(sec).padStart(2, '0')}"` : `${sec}"`;
};

/** 在运动详情心率 / 配速 / 海拔 / 步频原图上直接叠加对照虚线的 ECharts 配置（纯函数）。 */
export const buildOverlayChartOption = (opts: OverlayChartBuildOpts) => {
  const { kind, overlay, palette, dateA, dateB, distUnitShort, formatDistAxis, convertPace, formatPace, paceUnit } = opts;
  if (!overlay.distancesM.length) return null;
  const convertAlt = opts.convertElevation ?? ((m: number) => m);
  const altUnit = opts.elevationUnit ?? 'm';

  const rawA = kind === 'hr'
    ? overlay.hrA
    : kind === 'pace'
      ? overlay.paceSecA
      : kind === 'altitude'
        ? overlay.altitudeA
        : overlay.cadenceA;
  const rawB = kind === 'hr'
    ? overlay.hrB
    : kind === 'pace'
      ? overlay.paceSecB
      : kind === 'altitude'
        ? overlay.altitudeB
        : overlay.cadenceB;

  const seriesA = kind === 'pace'
    ? rawA.map((v) => (v == null ? null : convertPace(v)))
    : kind === 'altitude'
      ? rawA.map((v) => (v == null ? null : Math.round(convertAlt(v) * 10) / 10))
      : rawA;
  const seriesB = kind === 'pace'
    ? rawB.map((v) => (v == null ? null : convertPace(v)))
    : kind === 'altitude'
      ? rawB.map((v) => (v == null ? null : Math.round(convertAlt(v) * 10) / 10))
      : rawB;

  if (!seriesA.some((v) => v != null) && !seriesB.some((v) => v != null)) return null;

  const tone = kind === 'hr'
    ? palette.series.heart
    : kind === 'pace'
      ? palette.series.pace
      : kind === 'altitude'
        ? palette.series.altitude
        : palette.series.cadence;
  const labels = overlay.distancesM.map((m) => formatDistAxis(m));

  // 心率图上标出最大差异公里段阴影
  let markArea: Record<string, unknown> | undefined;
  const div = kind === 'hr' ? overlay.diff.biggestDivergence : null;
  if (div) {
    const startM = (div.startKm - 1) * 1000;
    const endM = div.endKm * 1000;
    const startIdx = overlay.distancesM.findIndex((m) => m >= startM);
    let endIdx = overlay.distancesM.length - 1;
    for (let i = overlay.distancesM.length - 1; i >= 0; i -= 1) {
      if (overlay.distancesM[i]! <= endM) { endIdx = i; break; }
    }
    if (startIdx >= 0 && endIdx > startIdx) {
      const bandColor = div.hrDeltaBpm < 0 ? palette.series.training : palette.series.heart;
      markArea = {
        silent: true,
        data: [[
          {
            xAxis: labels[startIdx],
            itemStyle: { color: `${bandColor}18` },
            ...(opts.divergenceLabel ? {
              label: {
                show: true,
                position: 'insideTop',
                distance: 4,
                formatter: opts.divergenceLabel,
                color: bandColor,
                fontSize: 10.5,
                fontWeight: 600,
              },
            } : {}),
          },
          { xAxis: labels[endIdx] },
        ]],
      };
    }
  }

  const fmtVal = (v: number | null) => {
    if (v == null) return '—';
    if (kind === 'pace') return `${formatPace(v)} ${paceUnit}`;
    if (kind === 'hr') return `${Math.round(v)} bpm`;
    if (kind === 'altitude') return `${Math.round(v)} ${altUnit}`;
    return `${Math.round(v)} spm`;
  };

  const fmtDiff = (vA: number | null, vB: number | null) => {
    if (vA == null || vB == null) return '';
    if (kind === 'pace') {
      return vA < vB ? opts.deltaAhead(fmtSignedSec(vA - vB)) : vA > vB ? opts.deltaBehind(fmtSignedSec(vA - vB)) : '±0"';
    }
    const delta = Math.round(vA - vB);
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
    const unit = kind === 'hr' ? 'bpm' : kind === 'altitude' ? altUnit : 'spm';
    return `${sign}${Math.abs(delta)} ${unit}`;
  };

  return {
    animation: false,
    grid: { left: 8, right: 16, top: 14, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 12,
        interval: Math.max(0, Math.floor(labels.length / 5) - 1),
        formatter: (value: string) => `${value} ${distUnitShort}`,
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      inverse: kind === 'pace',
      boundaryGap: ['10%', '14%'],
      splitNumber: 3,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 12,
        formatter: (val: number) => (kind === 'pace' ? formatPace(val) : String(Math.round(val))),
      },
      splitLine: { show: true, lineStyle: { color: palette.gridSoft, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: palette.tooltipText, fontSize: 12.5 },
      extraCssText: 'border-radius:12px;box-shadow:0 10px 28px rgb(var(--drop) / calc(.22 * var(--drop-k)));-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);',
      axisPointer: { type: 'line', lineStyle: { color: palette.axis, width: 1, opacity: 0.5 } },
      formatter: (params: Array<{ dataIndex?: number }>) => {
        if (!Array.isArray(params) || !params.length) return '';
        const idx = params[0]?.dataIndex ?? 0;
        const distText = `${labels[idx] ?? ''} ${distUnitShort}`;
        const vA = seriesA[idx] ?? null;
        const vB = seriesB[idx] ?? null;
        const diffText = fmtDiff(vA, vB);
        return `<div style="display:grid;gap:3px;white-space:nowrap">`
          + `<span style="opacity:.65;font-size:11.5px">${distText}${diffText ? ` · <b>${diffText}</b>` : ''}</span>`
          + `<div style="display:flex;align-items:center;gap:7px;font-variant-numeric:tabular-nums"><span style="width:10px;height:2.5px;border-radius:2px;background:${tone}"></span><b>${fmtVal(vA)}</b><span style="opacity:.6;font-size:11.5px">${dateA}</span></div>`
          + `<div style="display:flex;align-items:center;gap:7px;font-variant-numeric:tabular-nums"><span style="width:10px;border-top:2px dashed ${palette.axis}"></span><span>${fmtVal(vB)}</span><span style="opacity:.6;font-size:11.5px">${dateB}</span></div>`
          + `</div>`;
      },
    },
    series: [
      {
        name: dateA,
        type: 'line',
        data: seriesA,
        showSymbol: false,
        smooth: 0.16,
        connectNulls: true,
        lineStyle: { width: 2.2, color: tone, join: 'round', cap: 'round' },
        itemStyle: { color: tone },
        areaStyle: {
          origin: kind === 'pace' ? 'end' : 'start',
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: `${tone}30` },
              { offset: 1, color: `${tone}00` },
            ],
          },
        },
        ...(markArea ? { markArea } : {}),
        z: 3,
      },
      {
        name: dateB,
        type: 'line',
        data: seriesB,
        showSymbol: false,
        smooth: 0.16,
        connectNulls: true,
        lineStyle: { width: 1.8, type: 'dashed', color: palette.axis, opacity: 0.85 },
        itemStyle: { color: palette.axis },
        z: 2,
      },
    ],
  };
};

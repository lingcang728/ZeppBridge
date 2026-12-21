/**
 * 单晚睡眠的确定性生理信号纯函数：
 * - 夜间心率触底位置（Nocturnal HR Nadir Timing）：平滑过滤单分钟传感器毛刺后定位整晚心率最低点，
 *   区分前半夜正常回落（吊床形）与后半夜偏晚触底（≥ 整晚 68% 且前半夜明显高于触底值）。
 * 只报告单晚客观观测事实，不编造多日伪因果。
 */
import type { NightTrack } from '../types';

export interface NocturnalHrNadir {
  /** 平滑后最低心率出现的时间戳（毫秒）。 */
  nadirMs: number;
  /** 平滑后最低心率（bpm，四舍五入）。 */
  nadirBpm: number;
  /** 最低点落在整晚睡眠区间内的比例（0..1）。 */
  progressPct: number;
  /** 入睡前 25% 时段平均心率（bpm）。 */
  earlyAvgBpm: number;
  /** 是否偏晚触底（落在整晚 68% 之后，且入睡初期明显高于触底心率）。 */
  late: boolean;
}

const MIN_SPAN_MS = 3 * 3_600_000;
const MIN_POINTS = 20;
const SMOOTH_HALF_WINDOW_MS = 12 * 60_000;
const LATE_THRESHOLD_PCT = 0.68;
const MIN_EARLY_DROP_BPM = 3;

export const analyzeNocturnalHrNadir = (
  tracks: readonly NightTrack[],
  sleepStartMs: number,
  sleepEndMs: number,
): NocturnalHrNadir | null => {
  const span = sleepEndMs - sleepStartMs;
  if (!Number.isFinite(span) || span < MIN_SPAN_MS) return null;
  const hrTrack = tracks.find((track) => track.metric === 'heart_rate');
  if (!hrTrack) return null;

  const points = hrTrack.points
    .filter(([ts, bpm]) => (
      Number.isFinite(ts)
      && Number.isFinite(bpm)
      && ts >= sleepStartMs
      && ts <= sleepEndMs
      && bpm >= 30
      && bpm <= 140
    ))
    .sort((a, b) => a[0] - b[0]);

  if (points.length < MIN_POINTS) return null;

  // 忽略入睡最初 10 分钟与醒前 10 分钟边缘，避免刚躺下或快醒时的剧烈波动干扰触底判定。
  const edgeMargin = Math.min(10 * 60_000, span * 0.05);
  let bestMs = points[0]![0];
  let bestSmoothed = Infinity;
  let left = 0;
  let right = 0;
  let sum = 0;

  for (let i = 0; i < points.length; i += 1) {
    const ts = points[i]![0];
    while (right < points.length && points[right]![0] <= ts + SMOOTH_HALF_WINDOW_MS) {
      sum += points[right]![1];
      right += 1;
    }
    while (left < right && points[left]![0] < ts - SMOOTH_HALF_WINDOW_MS) {
      sum -= points[left]![1];
      left += 1;
    }
    if (ts < sleepStartMs + edgeMargin || ts > sleepEndMs - edgeMargin) continue;
    const count = right - left;
    if (count < 3) continue;
    const mean = sum / count;
    if (mean < bestSmoothed) {
      bestSmoothed = mean;
      bestMs = ts;
    }
  }

  if (!Number.isFinite(bestSmoothed)) return null;

  const earlyCutoff = sleepStartMs + span * 0.25;
  const earlyPts = points.filter(([ts]) => ts <= earlyCutoff);
  if (earlyPts.length < 3) return null;
  const earlyAvg = earlyPts.reduce((acc, [, bpm]) => acc + bpm, 0) / earlyPts.length;
  const progressPct = Math.max(0, Math.min(1, (bestMs - sleepStartMs) / span));
  const late = progressPct >= LATE_THRESHOLD_PCT && earlyAvg - bestSmoothed >= MIN_EARLY_DROP_BPM;

  return {
    nadirMs: bestMs,
    nadirBpm: Math.round(bestSmoothed),
    progressPct,
    earlyAvgBpm: Math.round(earlyAvg),
    late,
  };
};

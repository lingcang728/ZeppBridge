import { localDay } from './album/album';
import type { SleepSession } from '../types';

const scopeRank = (scope?: string | null): number => {
  if (scope === 'user_fused') return 0;
  if (scope === 'device') return 1;
  return 2;
};

const timestampMs = (iso?: string | null): number => {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
};

/**
 * 选出最近一个醒来日的主睡眠：同一天有多段睡眠时取时长最长的一段，
 * 时长相同则依次按来源层级和醒来时刻打破平局（与评分趋势、睡眠环和摘要一致）。
 */
export const pickLatestMainSleep = (sessions: readonly SleepSession[]): SleepSession | null => {
  if (!sessions.length) return null;
  let latestDay = '';
  for (const session of sessions) {
    const day = localDay(session.end_time || session.start_time);
    if (day > latestDay) latestDay = day;
  }
  const sameDay = sessions.filter((session) => localDay(session.end_time || session.start_time) === latestDay);
  if (!sameDay.length) return sessions[0] ?? null;
  let best = sameDay[0]!;
  for (let i = 1; i < sameDay.length; i += 1) {
    const candidate = sameDay[i]!;
    const bestDur = Number.isFinite(best.duration_minutes) ? best.duration_minutes : -1;
    const candDur = Number.isFinite(candidate.duration_minutes) ? candidate.duration_minutes : -1;
    if (candDur !== bestDur) {
      if (candDur > bestDur) best = candidate;
      continue;
    }
    const bestRank = scopeRank(best.source_scope);
    const candRank = scopeRank(candidate.source_scope);
    if (candRank !== bestRank) {
      if (candRank < bestRank) best = candidate;
      continue;
    }
    if (timestampMs(candidate.end_time) > timestampMs(best.end_time)) {
      best = candidate;
    }
  }
  return best;
};

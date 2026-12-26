import type { SleepSession } from '../../types';
import { localDay } from '../../lib/album/album';
import { isFiniteNumber } from '../../lib/format';

/** 当地中午之后的分钟数（一晚不会被午夜劈成两半）。 */
const afterNoon = (iso: string) => {
  const d = new Date(iso);
  return (d.getHours() * 60 + d.getMinutes() - 720 + 1440) % 1440;
};
export const nightOf = (session: SleepSession) => {
  const from = afterNoon(session.start_time);
  return { from, to: from + Math.max(0, (Date.parse(session.end_time) - Date.parse(session.start_time)) / 60_000) };
};
export const nightScore = (session: SleepSession | undefined): number | null => {
  const score = session?.score;
  return isFiniteNumber(score) && score > 0 ? Math.round(score) : null;
};
export const stagesOf = (s: SleepSession) => ({ deep: s.deep_minutes, light: s.light_minutes, rem: s.rem_minutes, awake: s.awake_minutes });
/** 睡前日志记在醒来那天下；午睡不算那一晚。 */
export const wakeDay = (session: SleepSession) => localDay(session.end_time);
export const isMainSleep = (session: SleepSession) => (session.duration_minutes ?? 0) >= 180;

import type { WorkoutPause } from '../types';

/**
 * 距离折算出的平均速度低于这个值（km/h），这段距离就不当真：健身房固定单车、划船机这类
 * 器械，手腕几乎不动，表只记下几米，除出来的配速是「2833'20" /km」这种数。1 km/h 比
 * 最慢的散步还慢得多，真在走路、跑步、骑车的记录碰不到这条线。
 */
export const MIN_CREDIBLE_SPEED_KMH = 1;

/**
 * 这条运动的距离能不能拿来显示、算配速：有正数距离，且用时已知时平均速度不低于
 * {@link MIN_CREDIBLE_SPEED_KMH}。用时未知就只看距离本身。
 */
export function distanceIsCredible(distanceMeters: number | null | undefined, minutes: number | null | undefined): boolean {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters) || distanceMeters <= 0) return false;
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return true;
  return distanceMeters / 1000 / (minutes / 60) >= MIN_CREDIBLE_SPEED_KMH;
}

/** 每公里分钟 → 每小时公里。配速不是正数时没有速度。 */
export const speedKmhFromPace = (minutesPerKm: number | null | undefined): number | null =>
  typeof minutesPerKm === 'number' && Number.isFinite(minutesPerKm) && minutesPerKm > 0 ? 60 / minutesPerKm : null;

/** Use the union of recorded pauses within the workout, never sample gaps. */
export function workoutTiming(
  startTime: string,
  endTime: string,
  distanceMeters: number | null | undefined,
  pauses: WorkoutPause[],
  reportedMovingSeconds?: number | null,
) {
  const start = Date.parse(startTime);
  const end = Date.parse(endTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const intervals = pauses
    .map(pause => [Math.max(start, Date.parse(pause.start_time)), Math.min(end, Date.parse(pause.end_time))])
    .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to! > from!)
    .sort((a, b) => a[0]! - b[0]!);
  let pausedMs = 0;
  let coveredUntil = start;
  for (const [from, to] of intervals) {
    pausedMs += Math.max(0, to! - Math.max(from!, coveredUntil));
    coveredUntil = Math.max(coveredUntil, to!);
  }
  const elapsedMinutes = (end - start) / 60_000;
  const hasReportedTime = typeof reportedMovingSeconds === 'number'
    && Number.isFinite(reportedMovingSeconds) && reportedMovingSeconds >= 0
    && reportedMovingSeconds <= elapsedMinutes * 60;
  const movingMinutes = hasReportedTime ? reportedMovingSeconds / 60 : elapsedMinutes - pausedMs / 60_000;
  const pausedMinutes = elapsedMinutes - movingMinutes;
  const distanceKm = distanceIsCredible(distanceMeters, movingMinutes > 0 ? movingMinutes : elapsedMinutes)
    ? distanceMeters! / 1000 : null;
  return {
    elapsedMinutes, pausedMinutes, movingMinutes,
    movingPace: distanceKm && movingMinutes > 0 ? movingMinutes / distanceKm : null,
    elapsedPace: distanceKm ? elapsedMinutes / distanceKm : null,
  };
}

import type { DeviceProfile, SleepSession, Workout } from '../types';
import { displayableWorkouts, workoutDurationMinutes, workoutTypeKey } from './workouts';
import { localDateString } from './format';

/**
 * 一台设备记下了什么：从运动和睡眠里挑出属于它的，按周或按月数。
 *
 * 同一块表在两个通道里编号不同：旧通道写 device_id，官方授权写序列号，两个都算它。
 * 账户里已经解绑的旧表只剩运动来源里的型号编号（`run.61.huami.com` 的 61），这时先靠它认出运动，
 * 再用那些运动上的 device_id 去认睡眠。没写是哪台记的不算进任何一台。
 */
export interface RecordBucket { start: Date; end: Date; workouts: number; nights: number }
export interface DeviceRecords {
  workouts: number; minutes: number; nights: number; days: number;
  last: string | null;
  unit: 'week' | 'month';
  buckets: RecordBucket[];
  sports: { type: string; count: number }[];
}

const norm = (value?: string | null) => (value ?? '').trim().toLowerCase();
const sourceCode = (value?: string | null) => /^[^.]+\.(\d+)\./.exec(value ?? '')?.[1] ?? '';
/** 不超过这么多天的按周看，再长按月看。 */
const WEEKLY_DAYS = 182;

const bucketStart = (date: Date, unit: 'week' | 'month') => (unit === 'month'
  ? new Date(date.getFullYear(), date.getMonth(), 1)
  : new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)));
const nextBucket = (date: Date, unit: 'week' | 'month') => (unit === 'month'
  ? new Date(date.getFullYear(), date.getMonth() + 1, 1)
  : new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7));

export const deviceRecords = (profile: Pick<DeviceProfile, 'device_id' | 'serial'>, workouts: Workout[], sleeps: SleepSession[]): DeviceRecords | null => {
  const ids = new Set([norm(profile.device_id), norm(profile.serial)].filter(Boolean));
  if (!ids.size) return null;
  const mine = displayableWorkouts(workouts).filter((one) => {
    if (ids.has(norm(one.device_id))) return true;
    const code = sourceCode(one.zepp_source);
    return Boolean(code) && ids.has(code);
  });
  for (const one of mine) if (one.device_id) ids.add(norm(one.device_id));

  const trained = mine.map((one) => ({ one, at: new Date(one.start_time) })).filter(({ at }) => !Number.isNaN(at.getTime()));
  // 睡眠算在醒来那天；同一天的午睡和夜里只算一晚。
  const nights = new Map<string, Date>();
  for (const sleep of sleeps) {
    const at = new Date(sleep.end_time || sleep.start_time);
    if (ids.has(norm(sleep.device_id)) && !Number.isNaN(at.getTime())) nights.set(localDateString(at), at);
  }
  const times = [...trained.map(({ at }) => at.getTime()), ...[...nights.values()].map((at) => at.getTime())];
  if (!times.length) return null;
  const first = times.reduce((a, b) => Math.min(a, b));
  const last = times.reduce((a, b) => Math.max(a, b));

  const unit = (last - first) / 86_400_000 <= WEEKLY_DAYS ? 'week' : 'month';
  const buckets: RecordBucket[] = [];
  const index = new Map<number, RecordBucket>();
  for (let start = bucketStart(new Date(first), unit); start.getTime() <= last; start = nextBucket(start, unit)) {
    const next = nextBucket(start, unit);
    const bucket = { start, end: new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1), workouts: 0, nights: 0 };
    buckets.push(bucket);
    index.set(start.getTime(), bucket);
  }
  const sports = new Map<string, number>();
  let minutes = 0;
  for (const { one, at } of trained) {
    index.get(bucketStart(at, unit).getTime())!.workouts += 1;
    minutes += workoutDurationMinutes(one) ?? 0;
    const type = workoutTypeKey(one);
    sports.set(type, (sports.get(type) ?? 0) + 1);
  }
  for (const at of nights.values()) index.get(bucketStart(at, unit).getTime())!.nights += 1;

  return {
    workouts: trained.length, minutes, nights: nights.size,
    days: new Set([...trained.map(({ at }) => localDateString(at)), ...nights.keys()]).size,
    last: new Date(last).toISOString(), unit, buckets,
    sports: [...sports].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
  };
};

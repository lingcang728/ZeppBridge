/**
 * 运动列表的日 / 周 / 月三档要的数据：每次运动折成一份，再按周、按天、按月分组。纯函数，不碰 DOM。
 * 三档都用练了多久来比；一周从周一开始，日期一律按本地算。
 */
import { localDay } from './album';

export interface WorkoutEntry {
  id: string;
  /** 在「可展示」列表里排第几（选择、拖选按它算）。 */
  index: number;
  start: string;
  /** 本地日期 YYYY-MM-DD。 */
  day: string;
  /** 运动类型和它的名字：同一天同类型的几次压成一条时按它认、用它起名。 */
  type: string;
  typeLabel: string;
  title: string;
  /** 导入来源（GPX / Strava……），表自己记的没有。 */
  source?: string;
  minutes: number;
  /** 距离不可信（器械上记下几米）或没有时是 null。 */
  meters: number | null;
  /** 有时间的心率区间；没有心率数据就是空的。 */
  zones: { index: number; seconds: number }[];
  art: string;
  /** 轨迹的颜色（CSS 颜色）。 */
  tone: string;
  /** 压在这一条里的每一次（新的在前）；没压过就只有自己。 */
  parts: WorkoutEntry[];
}

export interface DayGroup { day: string; entries: WorkoutEntry[]; minutes: number }
/** `key`：周是那周周一的日期，月是 YYYY-MM。 */
export interface EntryGroup { key: string; days: DayGroup[]; minutes: number; meters: number }

export const dateOfDay = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
export const addDays = (day: string, count: number): string => {
  const date = dateOfDay(day);
  return localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + count).toISOString());
};
/** 周一是 0。 */
export const weekdayOf = (day: string): number => (dateOfDay(day).getDay() + 6) % 7;
export const weekKey = (day: string): string => addDays(day, -weekdayOf(day));
export const monthKey = (day: string): string => day.slice(0, 7);

/** 同类型的几次合成一条：时长、公里、心率区间都相加；编号、图、轨迹跟最长的那次。 */
const mergeParts = (parts: WorkoutEntry[]): WorkoutEntry => {
  if (parts.length === 1) return parts[0]!;
  const lead = parts.reduce((best, each) => (each.minutes > best.minutes ? each : best));
  const zones = new Map<number, number>();
  parts.forEach((part) => part.zones.forEach((zone) => zones.set(zone.index, (zones.get(zone.index) ?? 0) + zone.seconds)));
  const known = parts.filter((part) => part.meters !== null);
  return {
    ...lead, parts, source: undefined,
    title: parts.every((part) => part.title === lead.title) ? lead.title : lead.typeLabel,
    minutes: parts.reduce((sum, part) => sum + part.minutes, 0),
    meters: known.length ? known.reduce((sum, part) => sum + part.meters!, 0) : null,
    zones: [...zones].sort((a, b) => a[0] - b[0]).map(([index, seconds]) => ({ index, seconds })),
  };
};
export const mergeSameType = (entries: readonly WorkoutEntry[]): WorkoutEntry[] => {
  const types = new Map<string, WorkoutEntry[]>();
  for (const entry of entries) types.set(entry.type, [...(types.get(entry.type) ?? []), entry]);
  return [...types.values()].map(mergeParts);
};

/** 列表是新的在前，分出来的组、天、条也都是新的在前。`merge`：同一天同类型的压成一条（选择记录时摊开）。 */
export const groupEntries = (entries: readonly WorkoutEntry[], keyOf: (day: string) => string, merge = true): EntryGroup[] => {
  const groups: EntryGroup[] = [];
  for (const entry of entries) {
    const key = keyOf(entry.day);
    let group = groups[groups.length - 1];
    if (group?.key !== key) { group = { key, days: [], minutes: 0, meters: 0 }; groups.push(group); }
    let day = group.days[group.days.length - 1];
    if (day?.day !== entry.day) { day = { day: entry.day, entries: [], minutes: 0 }; group.days.push(day); }
    day.entries.push(entry);
    day.minutes += entry.minutes;
    group.minutes += entry.minutes;
    group.meters += entry.meters ?? 0;
  }
  if (merge) groups.forEach((group) => group.days.forEach((day) => { day.entries = mergeSameType(day.entries); }));
  return groups;
};

/** 展开着的一条怎么记：哪天的哪种运动。 */
export const openKey = (entry: WorkoutEntry): string => `${entry.day}|${entry.type}`;

/** 还有更早的没读进来时，最后一组只读到一半：周和月先不画它（少画的那几天会被看成没练）。只有一组就照画。 */
export const wholeGroups = (groups: EntryGroup[], hasMore: boolean): EntryGroup[] =>
  (hasMore && groups.length > 1 ? groups.slice(0, -1) : groups);

/** 一天里挑最长的几次来画图，仍按时间先后（早的在前）。 */
export const leading = (entries: readonly WorkoutEntry[], limit = 3): WorkoutEntry[] => {
  const kept = new Set([...entries].sort((a, b) => b.minutes - a.minutes).slice(0, limit));
  return entries.filter((entry) => kept.has(entry)).reverse();
};

/** 周里最长的一天柱子多高（px）。 */
const POLE_MAX = 150;
/** 一天的柱子：一种运动一段，从上到下。再短也留 8px，看得见。 */
export const poleOf = (minutes: readonly number[], longestDay: number): number[] =>
  minutes.map((each) => Math.max(8, (each * POLE_MAX) / Math.max(1, longestDay)));

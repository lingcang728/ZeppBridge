import type { HourlySteps } from '../types';
import { localDateString } from './format';
import { today as currentToday } from './currentDay';

/**
 * 每小时步数按范围摊开：一行是一天（范围长时一行是一周、一个月），一行 24 格。
 *
 * 官方只回「有步数的小时」。所以：
 *   - 一天里有记录、某个小时没回 → 那一小时没走路；按天看画成空格（没有记录，不写 0），
 *     求平均时按 0 计入（那天确实有数据，只是那一小时没有步数）；
 *   - 一整天都没回 → 这一天不算「有记录的天」，不参与平均，整行空着。
 * 某个小时在所有有记录的天里都没出现过 → 平均也是空（null），不画成 0。
 */
export interface HourRow {
  /** 这一行覆盖的第一天 / 最后一天（按天时两者相同）。 */
  start: string;
  end: string;
  /** 这一行里有记录的天数。 */
  covered: number;
  /** 24 格；按天是那一小时的步数，按周是有记录的天里的日均；没有记录是 null。 */
  cells: Array<number | null>;
}

const addDays = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  return localDateString(new Date(y!, m! - 1, d! + days));
};

/** 从 start 到 end（含）的每一天。 */
export const dateSpan = (start: string, end: string): string[] => {
  const out: string[] = [];
  for (let day = start; day <= end && out.length < 1000; day = addDays(day, 1)) out.push(day);
  return out;
};

/** 范围的首尾：今天往回数 `days` 天（含今天）。 */
export const rangeBounds = (days: number, today = currentToday()): { start: string; end: string } => {
  const end = localDateString(today);
  return { start: addDays(end, -(Math.max(1, days) - 1)), end };
};

const indexByDate = (rows: HourlySteps[]) => {
  const byDate = new Map<string, Map<number, number>>();
  for (const row of rows) {
    const hours = byDate.get(row.date) ?? new Map<number, number>();
    hours.set(row.hour, row.steps);
    byDate.set(row.date, hours);
  }
  return byDate;
};

/** 若干天合成一行：有记录的天里各小时的日均；只有一天时就是那一天本身。 */
const rowOf = (dates: string[], byDate: Map<string, Map<number, number>>): HourRow => {
  const days = dates.map((date) => byDate.get(date)).filter((hours): hours is Map<number, number> => Boolean(hours?.size));
  const cells = Array.from({ length: 24 }, (_, hour) => {
    if (!days.some((hours) => hours.has(hour))) return null;
    return days.reduce((sum, hours) => sum + (hours.get(hour) ?? 0), 0) / days.length;
  });
  return { start: dates[0]!, end: dates[dates.length - 1]!, covered: days.length, cells };
};

/** 一行是多长：一天、一周、一个自然月。 */
export type HourSpan = 'day' | 'week' | 'month';

/**
 * 摊成行，最新的在最上面。按周时七天一行，从最后一天往回切（最上面那行以今天结尾）；按月时按自然月分。
 */
export const hourRows = (rows: HourlySteps[], start: string, end: string, span: HourSpan): HourRow[] => {
  const byDate = indexByDate(rows);
  const groups: string[][] = [];
  for (const date of dateSpan(start, end).reverse()) {
    const last = groups[groups.length - 1];
    const joins = last && (span === 'week' ? last.length < 7 : span === 'month' && last[0]!.slice(0, 7) === date.slice(0, 7));
    if (joins) last.unshift(date); else groups.push([date]);
  }
  return groups.map((dates) => rowOf(dates, byDate));
};

/** 整段范围的日均分布（只算有记录的天）。 */
export const averageRow = (rows: HourlySteps[], start: string, end: string): HourRow =>
  rowOf(dateSpan(start, end), indexByDate(rows));

/**
 * 画哪几个小时：平时走得到的那一段，两头夜里几乎不走的裁掉。`shown` 是正画着的各行：哪一行半夜真走过一段
 * （超过最多那一小时的一成），就把那个小时也画出来，不藏数。至少 12 个小时；什么都没有就画全天。
 */
export const hourWindow = (usual: Array<number | null>, shown: readonly HourRow[] = []): number[] => {
  const peak = Math.max(0, ...usual.map((cell) => cell ?? 0));
  const top = Math.max(0, ...shown.flatMap((row) => row.cells.map((cell) => cell ?? 0)));
  const busy = usual.flatMap((cell, hour) => ((cell ?? 0) > peak * 0.02 || shown.some((row) => (row.cells[hour] ?? 0) > top * 0.1) ? [hour] : []));
  if (!busy.length) return Array.from({ length: 24 }, (_, hour) => hour);
  const first = Math.min(busy[0]!, 12);
  const last = Math.max(busy[busy.length - 1]!, first + 11);
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
};

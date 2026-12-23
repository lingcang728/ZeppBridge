/* 年度回顾称号的第二半：出门时间之外，这一年最突出的一个特点。门槛都在 RULES 里。
 * 几条都过线时取离「满分」最近的一条；一条都没过线就没有第二半，不硬凑。 */
import { sportOf, type Sport } from '../cards/hands/sport';
import type { YearRecap } from '../../types/recap';

export type TraitKey = 'streak' | 'weekend' | 'climb' | 'long' | 'allround' | 'focus';
export interface Trait { key: TraitKey; value: number; sport?: Sport }

/** 少于这么多次就不下「你是晨行者」「你是连续型」这种结论。 */
export const VERDICT_MIN_WORKOUTS = 10;
/** `from` 是过线的值，`full` 只用来比较几条里哪条更突出。 */
const RULES: Record<TraitKey, { from: number; full: number }> = {
  streak: { from: 21, full: 60 }, // 最长连续天数
  weekend: { from: 0.55, full: 1 }, // 周六日占运动日
  climb: { from: 5000, full: 20_000 }, // 全年爬升，米
  long: { from: 3 * 3600, full: 10 * 3600 }, // 最久一次，秒
  allround: { from: 5, full: 6 }, // 叫得出名字的运动类别数，「其他」不算
  focus: { from: 0.8, full: 1 }, // 次数最多的一类占比
};
/** 爬升型还要够陡：平路跑得多，累计爬升也会很高。 */
const CLIMB_METERS_PER_KM = 10;
/** 全能型里每一类至少占这么多才算数。 */
export const ALLROUND_SHARE = 0.05;

const utcDay = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
};

/** 连着有运动的最长一段：几天、从哪天到哪天。一样长取靠前的。 */
export const longestRun = (dates: readonly string[]) => {
  const best = { days: 0, from: '', to: '' };
  let run = 0;
  let from = '';
  let last = Number.NaN;
  for (const date of dates) {
    const index = utcDay(date);
    if (index === last + 1) run += 1;
    else { run = 1; from = date; }
    last = index;
    if (run > best.days) Object.assign(best, { days: run, from, to: date });
  }
  return best;
};
export const longestStreak = (dates: readonly string[]) => longestRun(dates).days;

/** 1970-01-01 是周四。 */
const isWeekend = (date: string) => [2, 3].includes(((utcDay(date) % 7) + 7) % 7);

export const recapTrait = (recap: YearRecap): Trait | null => {
  if (recap.workouts < VERDICT_MIN_WORKOUTS || !recap.days.length) return null;
  const counts = new Map<Sport, number>();
  for (const { kind, count } of recap.kinds) counts.set(sportOf(kind), (counts.get(sportOf(kind)) ?? 0) + count);
  const shares = [...counts].map(([sport, count]) => ({ sport, share: count / recap.workouts }));
  const named = shares.filter((item) => item.sport !== 'other');
  const main = named.sort((a, b) => b.share - a.share)[0];
  const ascent = recap.ascent_m ?? 0;
  const steep = !!recap.distance_m && ascent / (recap.distance_m / 1000) >= CLIMB_METERS_PER_KM;

  const all: Trait[] = [
    { key: 'streak', value: longestStreak(recap.days.map((day) => day.date)) },
    { key: 'weekend', value: recap.days.filter((day) => isWeekend(day.date)).length / recap.days.length },
    { key: 'climb', value: steep ? ascent : 0 },
    { key: 'long', value: recap.longest_time?.seconds ?? 0 },
    { key: 'allround', value: named.filter((item) => item.share >= ALLROUND_SHARE).length },
    { key: 'focus', value: main?.share ?? 0, sport: main?.sport },
  ];
  const score = ({ key, value }: Trait) => (value - RULES[key].from) / (RULES[key].full - RULES[key].from);
  return all.filter((trait) => score(trait) >= 0).sort((a, b) => score(b) - score(a))[0] ?? null;
};

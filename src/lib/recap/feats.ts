/* 「练得最多的几项」和「全年爬升」：每张牌拿一样人人都知道的东西来比，先说到了哪、再说还差多少。
 * 这里只有数字和口径；字在 recap.i18n，画在 featArt / climb。距离都是公认的约数（米）。 */
import type { Sport } from '../cards/hands/sport';
import { PEAKS } from './climb';

export const FEAT_SPORTS = ['run', 'hike', 'ride', 'swim', 'strength'] as const satisfies readonly Sport[];
export type FeatSport = (typeof FEAT_SPORTS)[number];
export type FeatId = FeatSport | 'climb';
/** 一年练过这么多次的项目才有自己的牌，最多几张。 */
export const FEAT_MIN_WORKOUTS = 8;
export const FEAT_CARDS = 3;
/** 第一座山都没翻过，就只留「运动足迹」里那一行。 */
export const CLIMB_MIN = PEAKS[0]!.meters;

export type Stop = 'beijing' | 'tianjin' | 'shanghai' | 'guangzhou' | 'singapore' | 'london' | 'paris' | 'rome' | 'athens' | 'cairo';
/** 从第一座城市出发的直线距离。中文界面从北京出发，其他语言从伦敦出发。 */
export const ROUTES: Record<'china' | 'europe', readonly { key: Stop; meters: number }[]> = {
  china: [{ key: 'beijing', meters: 0 }, { key: 'tianjin', meters: 110_000 }, { key: 'shanghai', meters: 1_070_000 }, { key: 'guangzhou', meters: 1_890_000 }, { key: 'singapore', meters: 4_470_000 }],
  europe: [{ key: 'london', meters: 0 }, { key: 'paris', meters: 340_000 }, { key: 'rome', meters: 1_430_000 }, { key: 'athens', meters: 2_390_000 }, { key: 'cairo', meters: 3_510_000 }],
};
export type River = 'seine' | 'rhine' | 'danube' | 'yangtze';
export const RIVERS: readonly { key: River; meters: number }[] = [
  { key: 'seine', meters: 777_000 }, { key: 'rhine', meters: 1_230_000 }, { key: 'danube', meters: 2_850_000 }, { key: 'yangtze', meters: 6_300_000 },
];
export const OCEAN = { titanic: 3_800, floor: 10_935 };
/** 走一圈多长：西湖约 10 公里，纽约中央公园的环路 6.1 英里。 */
export const LAPS = { westLake: 10_000, centralPark: 9_800 };
const DAY = 86_400;

/** 走到哪一级、下一级是哪个、走完最后一级一共几趟。 */
export const rung = <T extends { meters: number }>(steps: readonly T[], amount: number) => {
  const done = steps.filter((step) => step.meters <= amount);
  const next = steps.find((step) => step.meters > amount) ?? null;
  const last = steps[steps.length - 1]!;
  return { reached: done[done.length - 1] ?? null, next, gap: next ? next.meters - amount : 0, times: amount / last.meters };
};
/** 从海面到最深的海底再回来算一趟。 */
export const dive = (meters: number) => {
  const { titanic, floor } = OCEAN;
  const trip = floor * 2;
  const trips = Math.floor(meters / trip);
  const rest = meters - trips * trip;
  if (trips) return { stage: 'trips' as const, trips, gap: trip - rest };
  if (meters >= floor) return { stage: 'floor' as const, trips, gap: trip - meters };
  if (meters >= titanic) return { stage: 'titanic' as const, trips, gap: floor - meters };
  return { stage: 'start' as const, trips, gap: titanic - meters };
};
export const laps = (meters: number, lap: number) => { const done = Math.floor(meters / lap); return { done, gap: (done + 1) * lap - meters }; };
/** 不停地练，练了几天几夜。 */
export const nonstop = (seconds: number) => laps(seconds, DAY);

/** 哪几项有自己的牌：练得最多的在前。游泳没到一公里、徒步没走满一圈这种，比了也没意思，不发。 */
export const pickFeats = (tally: readonly { sport: Sport; count: number; meters: number; seconds: number }[]): FeatSport[] => tally
  .filter((item): item is typeof item & { sport: FeatSport } => (FEAT_SPORTS as readonly Sport[]).includes(item.sport) && item.count >= FEAT_MIN_WORKOUTS)
  .filter(({ sport, meters, seconds }) => {
    if (sport === 'strength') return seconds >= 3600;
    return meters >= { run: 20_000, ride: 100_000, swim: 1_000, hike: LAPS.westLake }[sport];
  })
  .slice(0, FEAT_CARDS).map((item) => item.sport);

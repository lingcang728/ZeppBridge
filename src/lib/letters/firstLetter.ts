/**
 * 第一封来信的两件纯计算：运动按大类归拢（练最多的是哪一类），信末能接着问 AI 的几问。
 * 大类只用发牌那一份 `sportOf`；常练什么就围着什么问，不默认人人都跑步。
 */
import { planTomorrow, recoveryDay, reviewWorkout, sportOf, sportProfile, type Hand, type HandFacts, type HandWorkout, type Sport } from '../cards/hands';
import { MIN_WORKOUT_SECONDS } from '../cards/hands/constants';
import type { FirstLetter } from '../../types/letters';

export interface FirstLetterSports {
  count: number;
  /** 有距离记录的加起来；一次都没有就是 null，不写 0。 */
  distanceM: number | null;
  durationS: number;
  top: { sport: Sport; count: number; /** 这一类里练得最多的那一种。 */ type: string; /** 这一类里只有一种类型。 */ single: boolean };
}

/** 一次运动都没有就是 null。 */
export const sportTotals = (letter: Pick<FirstLetter, 'sports'>): FirstLetterSports | null => {
  if (!letter.sports.length) return null;
  const groups = new Map<Sport, { count: number; last: string; types: FirstLetter['sports'] }>();
  for (const row of letter.sports) {
    const sport = sportOf(row.workout_type);
    const group = groups.get(sport) ?? { count: 0, last: '', types: [] };
    groups.set(sport, { count: group.count + row.count, last: row.last_start > group.last ? row.last_start : group.last, types: [...group.types, row] });
  }
  const [sport, group] = [...groups].sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last))[0]!;
  const type = [...group.types].sort((a, b) => b.count - a.count || b.last_start.localeCompare(a.last_start))[0]!.workout_type;
  const distances = letter.sports.flatMap((row) => (row.distance_m ? [row.distance_m] : []));
  return {
    count: letter.sports.reduce((sum, row) => sum + row.count, 0),
    distanceM: distances.length ? distances.reduce((sum, m) => sum + m, 0) : null,
    durationS: letter.sports.reduce((sum, row) => sum + row.duration_s, 0),
    top: { sport, count: group.count, type, single: group.types.length === 1 },
  };
};

export type FirstAskKind = 'sleep' | 'workout' | 'plan';
export interface FirstAsk { kind: FirstAskKind; hand: Hand; /** 复盘的那一次。 */ workout: HandWorkout | null }

/**
 * 信末的按钮：看看最近睡得怎么样、复盘最近一次常练的运动、排明天。发不出牌的那一问不出。
 * 复盘哪一次：常练大类里最近的一次；没有常练的就是最近一次够长的。
 */
export const firstLetterAsks = (facts: HandFacts): FirstAsk[] => {
  const asks: FirstAsk[] = [];
  const night = [...facts.nights].reverse().find((item) => item.date <= facts.today && item.duration_min !== null);
  const sleep = night ? recoveryDay(facts, night.date) : null;
  if (sleep?.ok && sleep.hand.cards.length) asks.push({ kind: 'sleep', hand: sleep.hand, workout: null });

  const done = facts.workouts.filter((w) => w.duration_s >= MIN_WORKOUT_SECONDS && w.date <= facts.today).reverse();
  const top = sportProfile(facts.workouts, facts.today)[0];
  const last = (top ? done.find((w) => sportOf(w.workout_type) === top) : undefined) ?? done[0];
  const review = last ? reviewWorkout(facts, last.workout_id) : null;
  if (last && review?.ok && review.hand.cards.length) asks.push({ kind: 'workout', hand: review.hand, workout: last });

  const plan = planTomorrow(facts);
  if (plan.ok && plan.hand.cards.length) asks.push({ kind: 'plan', hand: plan.hand, workout: null });
  return asks;
};

/** 本机不满一年：信末附一行补拉。 */
export const shortOfAYear = (letter: Pick<FirstLetter, 'covered_days'>): boolean => letter.covered_days < 365;

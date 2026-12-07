/**
 * 力量进步的排版计算：后端算好的数怎么画。不再算纪录、不再汇总进步，只取数、换单位。
 */
import { kgIn } from '../strengthFormat';
import { levelOf, muscleLoad, type MuscleLoad } from '../anatomy/zeppMuscles';
import type { StrengthExerciseProgress, StrengthExerciseSession, StrengthWeek } from '../../types';

/** 4 周 / 12 周 / 6 个月 / 1 年 / 全部（0 = 不限）。 */
export const STRENGTH_RANGES = [28, 84, 182, 365, 0] as const;
export type StrengthRange = (typeof STRENGTH_RANGES)[number];
export const DEFAULT_STRENGTH_RANGE: StrengthRange = 182;

/** 单动作曲线画哪一样。没录过重量的动作只有「最多次数」。 */
export type CurveKind = 'top_weight' | 'reps_at_weight' | 'volume' | 'one_rep_max' | 'max_reps';
export const curvesOf = (exercise: StrengthExerciseProgress): CurveKind[] => {
  if (!exercise.weightUnit) return ['max_reps'];
  const out: CurveKind[] = ['top_weight'];
  if (exercise.commonWeightsKg.length) out.push('reps_at_weight');
  out.push('volume');
  if (exercise.sessions.some((session) => session.estimatedOneRepMaxKg !== null)) out.push('one_rep_max');
  return out;
};

/** 曲线和指标色登记（lib/metricTone.ts）用同一个名字。 */
export const CURVE_METRIC: Record<CurveKind, string> = {
  top_weight: 'strength_top_weight', reps_at_weight: 'strength_reps', volume: 'strength_volume',
  one_rep_max: 'strength_one_rep_max', max_reps: 'strength_reps',
};

const sameWeight = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

/** 一场在这条曲线上的值（重量已换成显示单位）；没有就是 null，不画点。 */
export const curveValue = (session: StrengthExerciseSession, kind: CurveKind, unit: 'kg' | 'lb', weightKg: number | null): number | null => {
  const mass = (kg: number | null) => (kg === null ? null : kgIn(kg, unit));
  switch (kind) {
    case 'top_weight': return mass(session.topWeightKg);
    case 'volume': return mass(session.volumeKg);
    case 'one_rep_max': return mass(session.estimatedOneRepMaxKg);
    case 'max_reps': return session.maxReps > 0 ? session.maxReps : null;
    case 'reps_at_weight': return weightKg === null ? null : session.repsAt.find((entry) => sameWeight(entry.weightKg, weightKg))?.reps ?? null;
  }
};

const RECORD_OF = {
  top_weight: 'max_weight', volume: 'session_volume', one_rep_max: 'one_rep_max', max_reps: 'max_reps',
} as const;

export interface CurvePoint { date: string; value: number; record: boolean; session: StrengthExerciseSession }

/** 曲线上的点：只留有值的场次。「同重量次数」的纪录旗不分重量，按画着的这个重量自己认。 */
export const curvePoints = (exercise: StrengthExerciseProgress, kind: CurveKind, unit: 'kg' | 'lb', weightKg: number | null): CurvePoint[] => {
  const atWeight = exercise.records.repsAtWeight.find((one) => one.weightKg !== null && weightKg !== null && sameWeight(one.weightKg, weightKg));
  const out: CurvePoint[] = [];
  for (const session of exercise.sessions) {
    const value = curveValue(session, kind, unit, weightKg);
    if (value === null) continue;
    const record = kind === 'reps_at_weight'
      ? atWeight?.workoutId === session.workoutId && session.newRecords.includes('reps_at_weight')
      : session.newRecords.includes(RECORD_OF[kind]);
    out.push({ date: session.date, value, record, session });
  }
  return out;
};

/** 每周那张图看哪一样：组数、容量、生理负荷分开看，不叠在一张图上。 */
export type WeekKind = 'sets' | 'volume' | 'load';

/** 这段时间里练到的肌群，组数多的在前；辅助参与的组另计。 */
export interface MuscleTotal { muscleGroup: string; sets: number; secondarySets: number }
export const muscleTotals = (weeks: readonly StrengthWeek[]): MuscleTotal[] => {
  const byGroup = new Map<string, MuscleTotal>();
  for (const muscle of weeks.flatMap((week) => week.muscles)) {
    const row = byGroup.get(muscle.muscleGroup) ?? { muscleGroup: muscle.muscleGroup, sets: 0, secondarySets: 0 };
    row.sets += muscle.sets;
    row.secondarySets += muscle.secondarySets;
    byGroup.set(muscle.muscleGroup, row);
  }
  return [...byGroup.values()].sort((a, b) => b.sets - a.sets || b.secondarySets - a.secondarySets);
};

/**
 * 人形图：这段时间每块练了几组。深浅按这段时间练得最多的那块来分（一场的门槛放到几周上会全部顶满）；
 * 主练每组记 1、辅助记 0.5，只用来画深浅。
 */
export const muscleFigure = (totals: readonly MuscleTotal[]): MuscleLoad => {
  const row = (id: string, sets: number, primaryGroup: string | null, secondaryGroups: string[]) =>
    ({ id, sets, mainPositions: [], subPositions: [], primaryGroup, secondaryGroups });
  const load = muscleLoad(totals.flatMap(({ muscleGroup, sets, secondarySets }) => [
    row(muscleGroup, sets, muscleGroup, []),
    row(`${muscleGroup}:secondary`, secondarySets, null, [muscleGroup]),
  ]));
  const most = Math.max(0, ...[...load.byShape.values()].map((shape) => shape.score));
  for (const shape of load.byShape.values()) shape.level = most > 0 ? levelOf(Math.max(1, (shape.score / most) * 7)) : 0;
  return load;
};

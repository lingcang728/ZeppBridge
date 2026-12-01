import { describe, expect, it } from 'vitest';
import { curvePoints, curvesOf, muscleFigure, muscleTotals } from '../progress';
import { curveOption, weekOption } from '../charts';
import { exerciseLabel } from '../label';
import { strengthCatalogMessages } from '../../strengthCatalog.i18n';
import { chartPalettes } from '../../echartsTheme';
import type { StrengthExerciseProgress, StrengthExerciseSession, StrengthWeek } from '../../../types';

/* 数值都是虚构的。 */
const session = (date: string, extra: Partial<StrengthExerciseSession> = {}): StrengthExerciseSession => ({
  workoutId: `w-${date}`, date, sets: 3, reps: 24, topWeightKg: 60, topWeightReps: 8, bestSetVolumeKg: 480, volumeKg: 1440,
  setsWithoutWeight: 0, estimatedOneRepMaxKg: 76, maxReps: 8, repsAt: [{ weightKg: 60, reps: 8 }], newRecords: [], ...extra,
});
const exercise = (extra: Partial<StrengthExerciseProgress> = {}): StrengthExerciseProgress => ({
  actionCode: 6, sourceCodes: [6], exerciseKey: 'bench_press', exerciseName: null, alias: null, muscleGroup: 'chest', secondaryMuscleGroups: [],
  muscleCorrected: false, selfWeight: false, weightUnit: 'kg', sessions: [], commonWeightsKg: [60],
  records: { maxWeight: null, bestSetVolume: null, bestSessionVolume: null, bestOneRepMax: null, maxReps: null, repsAtWeight: [] }, ...extra,
});
const week = (muscles: StrengthWeek['muscles'], extra: Partial<StrengthWeek> = {}): StrengthWeek => ({
  weekStart: '2026-06-01', weekEnd: '2026-06-07', partial: false, sessions: 1, sessionsWithoutSets: 0, muscles, trainingLoad: null, trainingLoadSessions: 0, ...extra,
});
const muscle = (muscleGroup: string, sets: number, secondarySets = 0, volumeKg: number | null = null) =>
  ({ muscleGroup, sets, volumeKg, setsWithoutWeight: 0, secondarySets });

describe('单动作曲线', () => {
  it('没录过重量的动作只看次数，没有估算 1RM 就不给那一项', () => {
    expect(curvesOf(exercise({ weightUnit: null, commonWeightsKg: [] }))).toEqual(['max_reps']);
    expect(curvesOf(exercise({ sessions: [session('2026-06-01', { estimatedOneRepMaxKg: null })] }))).toEqual(['top_weight', 'reps_at_weight', 'volume']);
  });

  it('没有值的场次不画点，不补 0', () => {
    const points = curvePoints(exercise({
      sessions: [session('2026-06-01'), session('2026-06-08', { topWeightKg: null, volumeKg: null, repsAt: [] }), session('2026-06-15', { topWeightKg: 65, newRecords: ['max_weight'] })],
    }), 'top_weight', 'kg', null);
    expect(points.map((point) => [point.date, point.value, point.record])).toEqual([['2026-06-01', 60, false], ['2026-06-15', 65, true]]);
  });

  it('同重量次数：纪录按画着的这个重量认，别的重量刷新了不算', () => {
    const list = [
      session('2026-06-01'),
      session('2026-06-08', { repsAt: [{ weightKg: 60, reps: 8 }, { weightKg: 40, reps: 15 }], newRecords: ['reps_at_weight'] }),
      session('2026-06-15', { repsAt: [{ weightKg: 60, reps: 10 }], newRecords: ['reps_at_weight'] }),
    ];
    const record = { value: 10, workoutId: 'w-2026-06-15', date: '2026-06-15', weightKg: 60, reps: 10 };
    const points = curvePoints(exercise({ sessions: list, records: { ...exercise().records, repsAtWeight: [record] } }), 'reps_at_weight', 'kg', 60);
    expect(points.map((point) => [point.value, point.record])).toEqual([[8, false], [8, false], [10, true]]);
  });

  it('按磅记的动作换成磅画', () => {
    const [point] = curvePoints(exercise({ sessions: [session('2026-06-01', { topWeightKg: 45.359237 })] }), 'top_weight', 'lb', null);
    expect(point!.value).toBeCloseTo(100, 6);
  });

  it('动作名先用自己起的，没有才用字典；提示框里的名字要转义', () => {
    const named = exercise({ alias: '<b>卧推</b>' });
    expect(exerciseLabel(named, strengthCatalogMessages.zh)).toBe('<b>卧推</b>');
    expect(exerciseLabel(exercise(), strengthCatalogMessages.zh)).toBe(strengthCatalogMessages.zh.exercises.bench_press);
    const points = curvePoints(exercise({ sessions: [session('2026-06-01')] }), 'top_weight', 'kg', null);
    const option = curveOption(points, {
      color: '#000000', palette: chartPalettes.light, day: (date) => date, lines: () => [named.alias!], number: String, whole: false,
    }) as { tooltip: { formatter: (params: Array<{ dataIndex: number }>) => string } };
    expect(option.tooltip.formatter([{ dataIndex: 0 }])).not.toContain('<b>');
  });
});

describe('每周肌群', () => {
  const weeks = [week([muscle('chest', 6, 0, 1200), muscle('triceps', 2, 6, 200)]), week([muscle('chest', 4)])];

  it('主练和辅助分开数', () => {
    expect(muscleTotals(weeks)).toEqual([
      { muscleGroup: 'chest', sets: 10, secondarySets: 0 },
      { muscleGroup: 'triceps', sets: 2, secondarySets: 6 },
    ]);
  });

  it('柱子只叠主练；没有容量的周是空的，不是 0', () => {
    const text = {
      palette: chartPalettes.light, day: (date: string) => date, muscle: (group: string) => group, color: () => '#000000', loadColor: '#111111',
      unit: 'kg' as const, value: (_: string, value: number) => String(value), notes: () => [],
    };
    const data = (kind: 'sets' | 'volume' | 'load') => (weekOption(weeks, ['chest', 'triceps'], kind, text).series as Array<{ data: unknown[] }>).map((one) => one.data);
    expect(data('sets')).toEqual([[6, 4], [2, null]]);
    expect(data('volume')).toEqual([[1200, null], [200, null]]);
    expect(data('load')).toEqual([[null, null]]);
  });

  it('人形：练得最多的最深，只当过辅助的标成辅助', () => {
    const figure = muscleFigure([{ muscleGroup: 'chest', sets: 40, secondarySets: 0 }, { muscleGroup: 'biceps', sets: 0, secondarySets: 8 }]);
    const levels = [...figure.byShape].map(([key, shape]) => [key.split(':')[1], shape.level, shape.secondaryOnly]);
    expect(levels).toContainEqual(['chest', 3, false]);
    expect(levels).toContainEqual(['biceps', 1, true]);
    expect(muscleFigure([]).byShape.size).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  convertWeight, customExercise, exercisesFromRows, exercisesFromTemplate, guessMinutes, muscleRoles, nextSet, planFromRows, repSteps, sameSession, toLogSets, toTemplate, volumeKg,
  weightSteps, type DraftExercise,
} from '../logDraft';
import type { StrengthSetRow } from '../../../types';
import type { StrengthExercise } from '../../../types/strengthLog';

const exercise = (code: number, patch: Partial<StrengthExercise> = {}): StrengthExercise => ({
  action_code: code, exercise_key: `key_${code}`, exercise_name: null, alias: null, muscle_group: 'chest', secondary_muscle_groups: ['triceps'],
  self_weight: false, chinese_only: false, pose: null, equipment: 'dumbbell', tilt: 0, timed: false, ...patch,
});
const row = (code: number, reps: number, weight: number | null, patch: Partial<StrengthSetRow> = {}): StrengthSetRow =>
  ({ set_index: 1, action_code: code, reps, weight_value: weight, weight_unit: 'kg', ...patch });
const item = (patch: Partial<DraftExercise> = {}): DraftExercise => ({ uid: 1, exercise: exercise(30), unit: 'kg', sets: [], plan: [], planned: false, ...patch });
const PRESS = exercise(30);
const PLANK = exercise(97, { timed: true, self_weight: true, equipment: 'bodyweight', muscle_group: 'core', secondary_muscle_groups: ['shoulders'] });
let id = 0;
const uid = () => ++id;

describe('滚轮上的值', () => {
  it('递增、不重复、项数不多', () => {
    for (const steps of [weightSteps('kg', null), weightSteps('lb', null), repSteps(10)]) {
      expect(steps).toEqual([...new Set(steps)].sort((a, b) => a - b));
      expect(steps.length).toBeLessThanOrEqual(230);
    }
    expect(weightSteps('kg', null)).toEqual(expect.arrayContaining([22, 22.5, 57.5, 102.5]));
  });
  it('没有的值插进去，不换成最近的一格', () => {
    expect(weightSteps('kg', 9.98)).toContain(9.98);
    expect(repSteps(120)).toContain(120);
  });
});

describe('下一组从哪开始', () => {
  it('模板按它的第几组来，上次的只在一组都没做时用', () => {
    const plan = [{ weight: 20, reps: 10, seconds: null }, { weight: 24, reps: 8, seconds: null }];
    const sets = [{ weight: 21, reps: 9, seconds: null }];
    expect(nextSet(item({ plan, planned: true, sets }))).toMatchObject({ weight: 24, reps: 8 });
    expect(nextSet(item({ plan, sets }))).toMatchObject({ weight: 21, reps: 9 });
    expect(nextSet(item({ plan }))).toMatchObject({ weight: 20 });
  });
  it('自重动作默认不带重量，计时动作默认按秒', () => {
    expect(nextSet(item({ exercise: PLANK }))).toEqual({ weight: null, reps: 0, seconds: 45 });
  });
  it('手表记的平板支撑「1 次 + 用时」当成时间，单次极限硬拉不会', () => {
    expect(planFromRows([row(97, 1, null, { duration_ms: 60_000 })], PLANK, 'kg')).toEqual([{ weight: null, reps: 0, seconds: 60 }]);
    expect(planFromRows([row(30, 1, 100, { duration_ms: 30_000 })], PRESS, 'kg')).toEqual([{ weight: 100, reps: 1, seconds: null }]);
  });
});

describe('存和读', () => {
  it('录好的一次变回草稿，再存出去还是那几组', () => {
    const rows = [row(30, 10, 22), row(30, 8, 24.3), row(97, 0, null, { duration_ms: 45_000, bodyweight: true }), row(-5, 12, 9, { exercise_name: '自己的动作', muscle_group: 'back', weight_unit: 'lb' })];
    const items = exercisesFromRows(rows, [PRESS, PLANK], uid);
    expect(items.map((one) => one.sets.length)).toEqual([2, 1, 1]);
    const out = items.flatMap((one) => toLogSets(one));
    expect(out.map((one) => [one.action_code, one.reps, one.weight_value, one.weight_unit, one.duration_seconds, one.bodyweight])).toEqual([
      [30, 10, 22, 'kg', null, false], [30, 8, 24.3, 'kg', null, false], [97, 0, null, 'kg', 45, true], [-5, 12, 9, 'lb', null, false],
    ]);
    expect(out[3]).toMatchObject({ exercise_name: '自己的动作', muscle_group: 'back' });
    expect(out[0]!.exercise_name).toBeNull();
  });
  it('模板存做完的组，没做的存计划；换单位套用时落在滚轮的一格上', () => {
    const saved = toTemplate([item({ sets: [{ weight: 50, reps: 5, seconds: null }] }), item({ uid: 2, exercise: PLANK, planned: true, plan: [{ weight: null, reps: 0, seconds: 30 }] })]);
    const back = exercisesFromTemplate(saved, [PRESS, PLANK], 'lb', uid);
    expect(back[0]).toMatchObject({ planned: true, sets: [], plan: [{ weight: 110, reps: 5 }] });
    expect(back[1]!.plan).toEqual([{ weight: null, reps: 0, seconds: 30 }]);
  });
  it('自己起名的动作按名字认，同名不分两条', () => {
    const own = customExercise('  绳梯  ', 'core');
    expect(own).toMatchObject({ action_code: -1, exercise_name: '绳梯', muscle_group: 'core' });
    expect(exercisesFromRows([row(-9, 5, null, { exercise_name: '绳梯' }), row(-9, 6, null, { exercise_name: '绳梯' })], [], uid)).toHaveLength(1);
  });
});

describe('汇总和归并', () => {
  it('主练盖过辅助；没有带重量的组时总重量是空的，不是 0', () => {
    const roles = muscleRoles([item(), item({ uid: 2, exercise: exercise(38, { muscle_group: 'triceps', secondary_muscle_groups: ['chest', 'core'] }) })]);
    expect(Object.fromEntries(roles)).toEqual({ chest: 'primary', triceps: 'primary', core: 'secondary' });
    expect(volumeKg([item({ exercise: PLANK, sets: [{ weight: null, reps: 0, seconds: 45 }] })])).toBeNull();
    expect(volumeKg([item({ sets: [{ weight: 20, reps: 10, seconds: null }] })])).toBe(200);
  });
  it('重叠占较短那次的一半才算同一次', () => {
    expect(sameSession({ start: 0, end: 60 }, { start: 30, end: 120 })).toBe(true);
    expect(sameSession({ start: 0, end: 60 }, { start: 31, end: 120 })).toBe(false);
    expect(sameSession({ start: 0, end: 60 }, { start: 60, end: 90 })).toBe(false);
  });
  it('估的时长是 5 的倍数', () => {
    expect(guessMinutes(1)).toBe(10);
    expect(guessMinutes(13)).toBe(35);
    expect(convertWeight(100, 'kg', 'lb')).toBe(220);
  });
});

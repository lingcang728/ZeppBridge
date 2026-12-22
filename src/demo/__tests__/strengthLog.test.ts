import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoData } from '../dataset';
import { createDemoStrengthLog } from '../strengthLog';
import { demoStrengthDetail, loggedStrength } from '../strength';
import { dayKey } from '../rng';
import type { StrengthLog, StrengthLogDay, StrengthLogSet, StrengthPicker, StrengthTemplate } from '../../types/strengthLog';
import { POSE_PATHS } from '../../lib/strength/poses';

const set = (patch: Partial<StrengthLogSet> = {}): StrengthLogSet =>
  ({ action_code: 30, exercise_name: null, muscle_group: 'chest', reps: 10, weight_value: 22, weight_unit: 'kg', duration_seconds: null, bodyweight: false, ...patch });

describe('演示：手工录入力量训练', () => {
  beforeEach(() => loggedStrength.clear());

  it('录、改、删：没有手表记录时自己一条，删掉就没了', () => {
    const data = buildDemoData(new Date());
    const api = createDemoStrengthLog(data);
    const before = data.workouts.length;
    const start = new Date(Date.now() - 3 * 86_400_000); start.setHours(7, 0, 0, 0);
    const span = { start_time: start.toISOString(), end_time: new Date(start.getTime() + 40 * 60_000).toISOString() };
    const log = api.strength_log_save!({ input: { id: null, ...span, sets: [set()] } }) as StrengthLog;
    expect(log.merged).toBe(false);
    expect(data.workouts).toHaveLength(before + 1);
    api.strength_log_save!({ input: { id: log.id, ...span, sets: [set(), set({ reps: 8 })] } });
    expect(data.workouts).toHaveLength(before + 1);
    expect((api.strength_log_day!({ date: dayKey(start) }) as StrengthLogDay).logs[0]!.sets).toHaveLength(2);
    expect(() => api.strength_log_save!({ input: { id: null, ...span, sets: [set()] } })).toThrow();
    api.strength_log_delete!({ id: log.id });
    expect(data.workouts).toHaveLength(before);
  });

  it('和手表那次重叠就记到那一条上，删掉后还原', () => {
    const data = buildDemoData(new Date());
    const api = createDemoStrengthLog(data);
    const watch = data.workouts.find((one) => one.effective_type === 'strength' && demoStrengthDetail(one).sets.length > 5)!;
    const original = demoStrengthDetail(watch).sets.length;
    const before = data.workouts.length;
    const log = api.strength_log_save!({ input: { id: null, start_time: watch.start_time, end_time: watch.end_time!, sets: [set()] } }) as StrengthLog;
    expect(log).toMatchObject({ merged: true, workout_id: watch.workout_id });
    expect(data.workouts).toHaveLength(before);
    expect(demoStrengthDetail(watch).sets).toHaveLength(1);
    api.strength_log_delete!({ id: log.id });
    expect(demoStrengthDetail(watch).sets).toHaveLength(original);
  });

  it('动作的剪影都在，模板能存能删', () => {
    const api = createDemoStrengthLog(buildDemoData(new Date()));
    const { exercises, recent } = api.strength_picker!({}) as StrengthPicker;
    for (const one of exercises) expect(POSE_PATHS).toHaveProperty(one.pose!);
    expect(recent.length).toBeGreaterThan(3);
    const count = () => (api.strength_templates!({}) as StrengthTemplate[]).length;
    const start = count();
    const id = api.strength_template_save!({ id: null, name: 'A', exercises: [{ sets: [set()] }] });
    expect(count()).toBe(start + 1);
    api.strength_template_delete!({ id });
    expect(count()).toBe(start);
  });
});

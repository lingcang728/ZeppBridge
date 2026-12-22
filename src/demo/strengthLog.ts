/* 演示里的手工录入力量训练：动作、最近做过、模板、录、改、删都能走完，数据全是编的，刷新就没了。
 * 归并照后端 storage/strength_log.rs：和已有的力量训练重叠过半就记到那一条上，否则自己建一条。 */
import type { DemoData } from './dataset';
import { demoStrengthDetail, loggedStrength } from './strength';
import { dayKey } from './rng';
import { defineMessages, messagesOf } from '../i18n';
import { KILOGRAMS_PER_POUND } from '../lib/units';
import type { StrengthSetRow, Workout } from '../types';
import type {
  RecentStrengthExercise, StrengthEquipment, StrengthExercise, StrengthLog, StrengthLogInput, StrengthLogSet, StrengthTemplate, StrengthTemplateExercise,
} from '../types/strengthLog';

type DemoHandler = (args: Record<string, unknown>) => unknown;

const messages = defineMessages(
  { push: '推：胸和肩', legs: '腿和背' },
  { push: 'Push: chest and shoulders', legs: 'Legs and back' },
  { push: 'Empuje: pecho y hombros', legs: 'Piernas y espalda' },
  'demo/strengthLog',
);

type Row = [code: number, key: string, muscle: string, secondary: string, pose: string | null, equipment: StrengthEquipment | null, extra?: { tilt?: number; timed?: boolean; self?: boolean }];
const ROWS: Row[] = [
  [6, 'bench_press', 'chest', 'triceps shoulders', 'bench-press', 'barbell'],
  [30, 'dumbbell_bench_press', 'chest', 'triceps shoulders', 'bench-press', 'dumbbell'],
  [109, 'incline_dumbbell_bench_press', 'chest', 'shoulders triceps', 'bench-press', 'dumbbell', { tilt: 20 }],
  [110, 'incline_barbell_bench_press', 'chest', 'shoulders triceps', 'bench-press', 'barbell', { tilt: 20 }],
  [9, 'dumbbell_flys', 'chest', 'shoulders', 'chest-fly', 'dumbbell'],
  [121, 'cable_crossover', 'chest', 'shoulders', 'chest-fly', 'cable'],
  [126, 'chest_press_machine', 'chest', 'triceps', 'machine-press', 'machine'],
  [62, 'push_up', 'chest', 'triceps core', 'push-up', 'bodyweight', { self: true }],
  [64, 'pull_up', 'back', 'biceps', 'pull-up', 'bodyweight', { self: true }],
  [60, 'lat_pulldowns', 'back', 'biceps', 'lat-pulldown', 'cable'],
  [5, 'bent_over_row', 'back', 'biceps forearms', 'bent-row', 'barbell'],
  [66, 'seated_cable_row', 'back', 'biceps', 'seated-row', 'cable'],
  [20, 'single_arm_dumbbell_row_right', 'back', 'biceps', 'one-arm-row', 'dumbbell'],
  [68, 'straight_arm_pulldown', 'back', 'triceps', 'straight-arm-pulldown', 'cable'],
  [101, 'barbell_shrug', 'back', 'shoulders', 'shrug', 'barbell'],
  [63, 'shoulder_press', 'shoulders', 'triceps', 'overhead-press', null],
  [40, 'dumbbell_lateral_raise', 'shoulders', '', 'lateral-raise', 'dumbbell'],
  [41, 'dumbbell_front_raise', 'shoulders', 'chest', 'front-raise', 'dumbbell'],
  [95, 'bent_over_lateral_raise', 'shoulders', 'back', 'rear-fly', null],
  [67, 'upright_row', 'shoulders', 'biceps', 'upright-row', null],
  [76, 'dumbbell_biceps_curl', 'biceps', 'forearms', 'biceps-curl', 'dumbbell'],
  [90, 'barbell_biceps_curl', 'biceps', 'forearms', 'biceps-curl', 'barbell'],
  [38, 'rope_triceps_pushdowns', 'triceps', '', 'triceps-pushdown', 'cable'],
  [12, 'overhead_tricep_extensions', 'triceps', '', 'triceps-extension', null],
  [97, 'plank', 'core', 'shoulders', 'plank', 'bodyweight', { timed: true, self: true }],
  [69, 'russian_twist', 'core', '', 'russian-twist', 'bodyweight', { self: true }],
  [123, 'cable_crunch', 'core', '', 'crunch', 'cable'],
  [98, 'barbell_hip_thrust', 'glutes', 'legs', 'hip-thrust', 'barbell'],
  [107, 'kettlebell_swing', 'glutes', 'back core', 'kettlebell-swing', 'kettlebell'],
  [3, 'barbell_squats', 'legs', 'glutes core', 'squat', 'barbell'],
  [1, 'bodyweight_squats', 'legs', 'glutes', 'squat', 'bodyweight', { self: true }],
  [26, 'smith_machine_squats', 'legs', 'glutes', 'squat', 'smith'],
  [61, 'deadlift', 'legs', 'back glutes', 'deadlift', null],
  [103, 'farmers_walk_lunge', 'legs', 'glutes forearms', 'lunge', null],
  [100, 'standing_calf_raise', 'legs', '', 'calf-raise', null],
];
const EXERCISES: StrengthExercise[] = ROWS.map(([code, key, muscle, secondary, pose, equipment, extra]) => ({
  action_code: code, exercise_key: key, exercise_name: null, alias: null, muscle_group: muscle,
  secondary_muscle_groups: secondary ? secondary.split(' ') : [], self_weight: !!extra?.self, chinese_only: false,
  pose, equipment, tilt: extra?.tilt ?? 0, timed: !!extra?.timed,
}));
const BY_CODE = new Map(EXERCISES.map((one) => [one.action_code, one]));

const refused = (code: string) => Object.assign(new Error('Rejected sample strength entry'), { code: `err.strength_log.${code}` });

/** 界面交来的一组变成库里那种一行；自己起名的动作按名字给一个负数编号。 */
const rowOf = (set: StrengthLogSet, index: number): StrengthSetRow => {
  const known = BY_CODE.get(set.action_code);
  const name = set.exercise_name?.trim() || null;
  if (!known && !name) throw refused('exercise');
  const code = known ? known.action_code : -2 - [...name!].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 900_000, 7);
  const weight = set.weight_value;
  return {
    set_index: index + 1, action_code: code, exercise_key: known?.exercise_key ?? null, exercise_name: known ? null : name,
    muscle_group: known?.muscle_group ?? set.muscle_group, secondary_muscle_groups: known?.secondary_muscle_groups ?? [],
    reps: set.reps, weight_value: weight, weight_unit: set.weight_unit,
    weight_kg: weight === null ? null : Math.round(weight * (set.weight_unit === 'lb' ? KILOGRAMS_PER_POUND : 1) * 1000) / 1000,
    duration_ms: set.duration_seconds === null ? null : set.duration_seconds * 1000, bodyweight: set.bodyweight || null,
  };
};

const lift = (code: number, sets: Array<[reps: number, kg: number | null, seconds?: number]>): StrengthTemplateExercise => ({
  sets: sets.map(([reps, kg, seconds]) => ({
    action_code: code, exercise_name: null, muscle_group: BY_CODE.get(code)?.muscle_group ?? null, reps,
    weight_value: kg, weight_unit: 'kg', duration_seconds: seconds ?? null, bodyweight: kg === null,
  })),
});

export const createDemoStrengthLog = (data: DemoData): Record<string, DemoHandler> => {
  const stamp = data.now.toISOString();
  let nextId = 1;
  let logs: StrengthLog[] = [];
  let templates: Array<Omit<StrengthTemplate, 'name'> & { name: string | (() => string) }> = [
    { id: 1, name: () => messagesOf(messages).push, updated_at: stamp, exercises: [
      lift(30, [[10, 22], [10, 22], [8, 24]]), lift(63, [[10, 30], [8, 35]]), lift(40, [[15, 8], [12, 9]]), lift(97, [[0, null, 45], [0, null, 45]]),
    ] },
    { id: 2, name: () => messagesOf(messages).legs, updated_at: stamp, exercises: [
      lift(3, [[10, 60], [8, 70], [6, 80]]), lift(61, [[8, 80], [5, 100]]), lift(60, [[12, 45], [10, 50]]),
    ] },
  ];
  const own = (id: number) => `strength-log-${id}`;
  const isStrength = (workout: Workout) => (workout.effective_type ?? workout.normalized_type) === 'strength';
  const overlaps = (a: { start_time: string; end_time?: string | null }, b: { start_time: string; end_time?: string | null }) => {
    const [as, ae, bs, be] = [a.start_time, a.end_time ?? a.start_time, b.start_time, b.end_time ?? b.start_time].map((text) => Date.parse(text));
    const shared = Math.min(ae!, be!) - Math.max(as!, bs!);
    return shared > 0 && shared * 2 >= Math.min(ae! - as!, be! - bs!);
  };
  const release = (log: StrengthLog) => {
    loggedStrength.delete(log.workout_id);
    const at = data.workouts.findIndex((workout) => workout.workout_id === own(log.id));
    if (at >= 0) data.workouts.splice(at, 1);
  };
  const place = (log: StrengthLog) => {
    const target = data.workouts.find((workout) => isStrength(workout) && !loggedStrength.has(workout.workout_id) && overlaps(workout, log));
    log.merged = !!target;
    log.workout_id = target?.workout_id ?? own(log.id);
    if (!target) {
      const seconds = Math.round((Date.parse(log.end_time) - Date.parse(log.start_time)) / 1000);
      // 只有录入的东西：心率、消耗、负荷都没有，不编。
      const workout = {
        workout_id: log.workout_id, workout_type: 'strength', normalized_type: 'strength', type_source: 'numeric_mapped', user_override: null,
        effective_type: 'strength', custom_label: null, zepp_type: null, zepp_source: null, start_time: log.start_time, end_time: log.end_time,
        moving_seconds: seconds, gps_available: false, sample_count: 0, source_scope: 'local', device_id: null, synced_at: new Date().toISOString(), hr_zones: [],
      } as unknown as Workout;
      const before = data.workouts.findIndex((one) => one.start_time < workout.start_time);
      data.workouts.splice(before < 0 ? data.workouts.length : before, 0, workout);
    }
    loggedStrength.set(log.workout_id, log.sets);
  };

  const recent = (): RecentStrengthExercise[] => {
    const seen = new Map<number, RecentStrengthExercise>();
    for (const workout of [...data.workouts].filter(isStrength).sort((a, b) => b.start_time.localeCompare(a.start_time)).slice(0, 20)) {
      for (const set of demoStrengthDetail(workout).sets) {
        const known = seen.get(set.action_code);
        if (known) { if (known.start_time === workout.start_time) known.sets.push(set); continue; }
        const exercise = BY_CODE.get(set.action_code) ?? (set.exercise_name && set.action_code < 0 ? {
          action_code: set.action_code, exercise_key: null, exercise_name: set.exercise_name, alias: null, muscle_group: set.muscle_group ?? null,
          secondary_muscle_groups: [], self_weight: false, chinese_only: false, pose: null, equipment: null, tilt: 0, timed: false,
        } : null);
        if (exercise) seen.set(set.action_code, { exercise, start_time: workout.start_time, sets: [set] });
      }
    }
    return [...seen.values()].slice(0, 16);
  };

  return {
    strength_picker: () => structuredClone({ exercises: EXERCISES, recent: recent() }),
    strength_log_day: (a) => structuredClone({
      logs: logs.filter((log) => dayKey(new Date(log.start_time)) === a.date).sort((x, y) => x.start_time.localeCompare(y.start_time)),
      workouts: data.workouts.filter((workout) => isStrength(workout) && !workout.workout_id.startsWith('strength-log-') && dayKey(new Date(workout.start_time)) === a.date)
        .map((workout) => ({
          workout_id: workout.workout_id, start_time: workout.start_time, end_time: workout.end_time ?? workout.start_time, source: null,
          sets: demoStrengthDetail(workout).sets.length, log_id: logs.find((log) => log.workout_id === workout.workout_id)?.id ?? null,
        })),
    }),
    strength_log_save: (a) => {
      const input = a.input as StrengthLogInput;
      const length = Date.parse(input.end_time) - Date.parse(input.start_time);
      if (!input.sets.length) throw refused('empty');
      if (!(length >= 60_000 && length <= 12 * 3_600_000)) throw refused('time');
      if (Date.parse(input.end_time) > Date.now() + 5 * 60_000) throw refused('future');
      const old = logs.find((log) => log.id === input.id);
      if (input.id !== null && !old) throw refused('missing');
      if (logs.some((log) => log !== old && overlaps(log, input))) throw refused('overlap');
      const sets = input.sets.map(rowOf);
      if (old) release(old);
      const log: StrengthLog = { id: old?.id ?? nextId++, start_time: input.start_time, end_time: input.end_time, workout_id: '', merged: false, sets };
      place(log);
      logs = [...logs.filter((one) => one !== old), log];
      return structuredClone(log);
    },
    strength_log_delete: (a) => {
      const log = logs.find((one) => one.id === Number(a.id));
      if (!log) return false;
      release(log);
      logs = logs.filter((one) => one !== log);
      return true;
    },
    strength_templates: () => templates.map((one) => structuredClone({ ...one, name: typeof one.name === 'string' ? one.name : one.name() })),
    strength_template_save: (a) => {
      const name = String(a.name ?? '').trim();
      if (!name) throw refused('template_name');
      const old = templates.find((one) => one.id === a.id);
      const id = old?.id ?? Math.max(0, ...templates.map((one) => one.id)) + 1;
      const next = { id, name, updated_at: new Date().toISOString(), exercises: structuredClone(a.exercises as StrengthTemplateExercise[]) };
      templates = [next, ...templates.filter((one) => one !== old)];
      return id;
    },
    strength_template_delete: (a) => {
      const before = templates.length;
      templates = templates.filter((one) => one.id !== Number(a.id));
      return templates.length < before;
    },
  };
};

/* 手工录入力量训练的草稿：正在记的动作和组、滚轮上有哪些值、怎么变成交给后端的样子。
 * 没有界面，也不读写存储；界面状态在 components/today/strength/useStrengthDraft.ts。 */
import { KILOGRAMS_PER_POUND } from '../units';
import type { StrengthSetRow } from '../../types';
import type { StrengthExercise, StrengthLogSet, StrengthTemplateExercise } from '../../types/strengthLog';

export type WeightUnit = 'kg' | 'lb';

/** 重量 null = 自重，或者没有重量可记（弹力带）。次数和秒数只记一样。 */
export interface DraftSet {
  weight: number | null;
  reps: number;
  seconds: number | null;
}

export interface DraftExercise {
  uid: number;
  exercise: StrengthExercise;
  unit: WeightUnit;
  /** 做完的组。 */
  sets: DraftSet[];
  /** 模板或上次的组：下一组的滚轮停在哪，一共打算做几组。 */
  plan: DraftSet[];
  /** `plan` 来自模板：显示「共几组」。上次做的只当参考。 */
  planned: boolean;
}

export interface StrengthDraft {
  /** 正在改哪一次；null 是新的一次。 */
  logId: number | null;
  /** 改已有的那次时它原来的时间。 */
  startTime: string | null;
  endTime: string | null;
  /** 今天边练边记：从放进第一个动作开始计时。 */
  startedAt: string | null;
  template: { id: number; name: string } | null;
  exercises: DraftExercise[];
  activeUid: number | null;
}

export const emptyDraft = (): StrengthDraft => ({
  logId: null, startTime: null, endTime: null, startedAt: null, template: null, exercises: [], activeUid: null,
});

const round2 = (value: number) => Math.round(value * 100) / 100;
const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => round2(from + i * step));

const KG_STEPS = [...new Set([...range(0.5, 20, 0.5), ...range(20, 100, 1), ...range(22.5, 97.5, 5), ...range(100, 300, 2.5)])].sort((a, b) => a - b);
const LB_STEPS = [...new Set([...range(1, 30, 1), ...range(30, 200, 2.5), ...range(200, 660, 5)])].sort((a, b) => a - b);
const REPS = range(1, 100, 1);
const SECONDS = [...range(5, 300, 5), ...range(315, 900, 15)];
const MINUTES = [...range(1, 120, 1), ...range(125, 360, 5)];

/** 滚轮上没有的值（导入的 9.979、模板里的 102 次）插进它该在的位置，不悄悄换成最近的一格。 */
const withValue = (steps: number[], value: number | null): number[] =>
  value === null || value <= 0 || steps.includes(value) ? steps : [...steps, value].sort((a, b) => a - b);

export const weightSteps = (unit: WeightUnit, value: number | null) => withValue(unit === 'lb' ? LB_STEPS : KG_STEPS, value);
export const repSteps = (value: number) => withValue(REPS, value);
export const secondSteps = (value: number | null) => withValue(SECONDS, value);
export const minuteSteps = (value: number) => withValue(MINUTES, value);

const nearest = (steps: number[], value: number) => steps.reduce((best, step) => (Math.abs(step - value) < Math.abs(best - value) ? step : best), steps[0]!);

/** 别的单位记的重量换成现在用的单位，落在滚轮的一格上（只当下一组的起点，不改已经记下的）。 */
export const convertWeight = (weight: number | null, from: WeightUnit, to: WeightUnit): number | null => {
  if (weight === null || from === to) return weight;
  return nearest(to === 'lb' ? LB_STEPS : KG_STEPS, to === 'lb' ? weight / KILOGRAMS_PER_POUND : weight * KILOGRAMS_PER_POUND);
};

/** 什么都没参考时滚轮停在哪。 */
export const firstGuess = (exercise: StrengthExercise, unit: WeightUnit): DraftSet => {
  const free = isWeightless(exercise);
  const weight = free ? null : unit === 'lb' ? 45 : 20;
  return exercise.timed ? { weight, reps: 0, seconds: 45 } : { weight, reps: 10, seconds: null };
};

/** 默认不带重量的动作：自重和弹力带。仍然可以拨出重量（负重引体）。 */
export const isWeightless = (exercise: StrengthExercise): boolean =>
  exercise.self_weight || exercise.equipment === 'bodyweight' || exercise.equipment === 'band';

/** 下一组的滚轮停在哪：计划里对应的那一组 > 刚做完的一组 > 计划的最后一组 > 猜一个起点。 */
export const nextSet = (item: DraftExercise): DraftSet => {
  const at = item.sets.length;
  const from = (item.planned ? item.plan[at] : undefined) ?? item.sets[at - 1] ?? item.plan[at] ?? item.plan[item.plan.length - 1];
  return from ? { ...from } : firstGuess(item.exercise, item.unit);
};

const setFromRow = (row: Pick<StrengthSetRow, 'reps' | 'weight_value' | 'duration_ms' | 'bodyweight'>): DraftSet => ({
  weight: row.bodyweight || !row.weight_value ? null : row.weight_value,
  reps: row.reps,
  // 有次数的按次数算；手表的每一组都带用时，那不是「做了多少秒」。
  seconds: row.duration_ms && !row.reps ? Math.round(row.duration_ms / 1000) : null,
});

/** 上次做的几组，换成现在用的单位，当下一次的参考。 */
export const planFromRows = (rows: readonly StrengthSetRow[], exercise: StrengthExercise, unit: WeightUnit): DraftSet[] =>
  rows.map((row) => {
    const set = setFromRow(row);
    // 手表给平板支撑记「1 次 + 用时」。
    const seconds = set.seconds ?? (exercise.timed && row.duration_ms ? Math.round(row.duration_ms / 1000) : null);
    return { weight: convertWeight(set.weight, row.weight_unit, unit), reps: seconds ? 0 : Math.max(1, set.reps), seconds };
  });

/** 同一个动作：Zepp 编号按编号认，自己起名的和训记的按名字认（编号每次由后端重算）。 */
export const sameExercise = (a: { action_code: number; exercise_name?: string | null }, b: { action_code: number; exercise_name?: string | null }): boolean =>
  a.action_code >= 0 || b.action_code >= 0 ? a.action_code === b.action_code : (a.exercise_name ?? '').trim() === (b.exercise_name ?? '').trim();

/** 目录里找不到的动作（自己起名的），照记录里的样子拼一个。 */
export const exerciseFromSet = (set: { action_code: number; exercise_key?: string | null; exercise_name?: string | null; muscle_group?: string | null; secondary_muscle_groups?: string[] }): StrengthExercise => ({
  action_code: set.action_code, exercise_key: set.exercise_key ?? null, exercise_name: set.exercise_name ?? null, alias: null,
  muscle_group: set.muscle_group ?? null, secondary_muscle_groups: set.secondary_muscle_groups ?? [], self_weight: false, chinese_only: false,
  pose: null, equipment: null, tilt: 0, timed: false,
});

export const customExercise = (name: string, muscle: string): StrengthExercise =>
  exerciseFromSet({ action_code: -1, exercise_name: name.trim(), muscle_group: muscle });

const lookup = (set: { action_code: number; exercise_name?: string | null }, all: readonly StrengthExercise[]) => all.find((one) => sameExercise(one, set));

/** 已有的一次训练变回草稿：连着的同一个动作合成一条，做完的组都在。 */
export const exercisesFromRows = (rows: readonly StrengthSetRow[], all: readonly StrengthExercise[], uid: () => number): DraftExercise[] => {
  const out: DraftExercise[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    const set = setFromRow(row);
    if (last && sameExercise(last.exercise, row) && last.unit === row.weight_unit) { last.sets.push(set); continue; }
    out.push({ uid: uid(), exercise: lookup(row, all) ?? exerciseFromSet(row), unit: row.weight_unit === 'lb' ? 'lb' : 'kg', sets: [set], plan: [], planned: false });
  }
  return out;
};

export const exercisesFromTemplate = (template: readonly StrengthTemplateExercise[], all: readonly StrengthExercise[], unit: WeightUnit, uid: () => number): DraftExercise[] =>
  template.filter((one) => one.sets.length).map((one) => {
    const first = one.sets[0]!;
    return {
      uid: uid(), exercise: lookup(first, all) ?? exerciseFromSet(first), unit, sets: [], planned: true,
      plan: one.sets.map((set) => ({ weight: set.bodyweight ? null : convertWeight(set.weight_value, set.weight_unit, unit), reps: set.reps, seconds: set.duration_seconds })),
    };
  });

export const toLogSets = (item: DraftExercise, sets: readonly DraftSet[] = item.sets): StrengthLogSet[] => sets.map((set) => ({
  action_code: item.exercise.action_code,
  exercise_name: item.exercise.action_code < 0 ? item.exercise.exercise_name : null,
  muscle_group: item.exercise.muscle_group,
  reps: set.reps, weight_value: set.weight, weight_unit: item.unit, duration_seconds: set.seconds,
  bodyweight: set.weight === null && isWeightless(item.exercise) && item.exercise.equipment !== 'band',
}));

/** 模板存做完的组；一组还没做的动作存计划。 */
export const toTemplate = (exercises: readonly DraftExercise[]): StrengthTemplateExercise[] =>
  exercises.map((item) => ({ sets: toLogSets(item, item.sets.length ? item.sets : item.planned && item.plan.length ? item.plan : [nextSet(item)]) }));

/** 人体图：每个肌群是主练还是只帮了忙。 */
export const muscleRoles = (exercises: readonly DraftExercise[]): Map<string, 'primary' | 'secondary'> => {
  const roles = new Map<string, 'primary' | 'secondary'>();
  for (const { exercise } of exercises) for (const group of exercise.secondary_muscle_groups) roles.set(group, 'secondary');
  for (const { exercise } of exercises) if (exercise.muscle_group) roles.set(exercise.muscle_group, 'primary');
  return roles;
};

export const trains = (exercise: StrengthExercise, muscle: string): 'primary' | 'secondary' | null =>
  exercise.muscle_group === muscle ? 'primary' : exercise.secondary_muscle_groups.includes(muscle) ? 'secondary' : null;

/** 一个动作打算做几组：模板或上次做了几组就是几组，没有参考时四组。做满以后不再一直催下一组。 */
export const targetSets = (item: DraftExercise): number => item.plan.length || 4;

export const setCount = (exercises: readonly DraftExercise[]): number => exercises.reduce((sum, one) => sum + one.sets.length, 0);

/** 总重量（公斤）；一组带重量的都没有就是 null，不当成 0。 */
export const volumeKg = (exercises: readonly DraftExercise[]): number | null => {
  let total: number | null = null;
  for (const { unit, sets } of exercises) for (const set of sets) {
    if (set.weight !== null) total = (total ?? 0) + set.weight * (unit === 'lb' ? KILOGRAMS_PER_POUND : 1) * set.reps;
  }
  return total;
};

/** 做完再补记时大概练了多久：每组连休息算两分半，取整到 5 分钟。只当滚轮的起点，用户自己改。 */
export const guessMinutes = (sets: number): number => Math.min(180, Math.max(10, Math.ceil(sets * 2.5 / 5) * 5));

export interface Span { start: number; end: number }

/** 和后端归并同一条线：重叠至少占较短那次的一半，就是同一次训练。 */
export const sameSession = (a: Span, b: Span): boolean => {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return shared > 0 && shared * 2 >= Math.min(a.end - a.start, b.end - b.start);
};

/** 九大肌群，图例和选部位按这个顺序排。 */
export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core', 'glutes', 'legs'] as const;

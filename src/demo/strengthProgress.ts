/**
 * 演示里的力量进步（`strength_overview` / `strength_action_save`）：从演示的逐组明细推出来，口径和 core 的
 * `strength_progress` 一致（只算演示用得到的部分）。起名、归并、改肌群存在内存里，刷新就没了。
 */
import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import type { HandLift } from '../types/hands';
import type {
  StrengthActionLocal, StrengthExerciseProgress, StrengthExerciseSession, StrengthOverview, StrengthProgress, StrengthRecord,
  StrengthRecordKind, StrengthSetRow, StrengthWeek, Workout,
} from '../types';
import { at, dayKey, round } from './rng';
import { demoStrengthDetail } from './strength';
import { demoText } from './texts';

interface Session { workout: Workout; date: string; sets: StrengthSetRow[]; totalSets: number }

const sessionsOf = (data: DemoData): Session[] => data.workouts
  .filter((w) => w.effective_type === 'strength')
  .sort((a, b) => a.start_time.localeCompare(b.start_time))
  .map((workout) => {
    const detail = demoStrengthDetail(workout);
    return { workout, date: dayKey(new Date(workout.start_time)), sets: detail.sets, totalSets: detail.total_sets };
  });

const weightOf = (set: StrengthSetRow) => ((set.weight_kg ?? 0) > 0 ? round(set.weight_kg!, 2) : null);
const bodyweight = (code: number) => code === 97 || code === 1107;

const sessionOf = (workout: Workout, date: string, sets: StrengthSetRow[], selfWeight: boolean): StrengthExerciseSession => {
  const weighted = sets.flatMap((set) => (weightOf(set) === null ? [] : [{ kg: weightOf(set)!, reps: set.reps }]));
  const top = weighted.length ? Math.max(...weighted.map((set) => set.kg)) : null;
  const weights = [...new Set(weighted.map((set) => set.kg))].sort((a, b) => b - a);
  const best = (kg: number) => Math.max(...weighted.filter((set) => set.kg === kg).map((set) => set.reps));
  const estimates = selfWeight ? [] : weighted.filter((set) => set.reps >= 1 && set.reps <= 10).map((set) => (set.reps === 1 ? set.kg : set.kg * (1 + set.reps / 30)));
  return {
    workoutId: workout.workout_id, date, sets: sets.length, reps: sets.reduce((sum, set) => sum + set.reps, 0),
    topWeightKg: top, topWeightReps: top === null ? null : best(top),
    bestSetVolumeKg: weighted.length ? round(Math.max(...weighted.map((set) => set.kg * set.reps)), 2) : null,
    volumeKg: weighted.length ? round(weighted.reduce((sum, set) => sum + set.kg * set.reps, 0), 2) : null,
    setsWithoutWeight: sets.length - weighted.length,
    estimatedOneRepMaxKg: estimates.length ? round(Math.max(...estimates), 2) : null,
    maxReps: Math.max(...sets.map((set) => set.reps)),
    repsAt: weights.map((weightKg) => ({ weightKg, reps: best(weightKg) })),
    newRecords: [],
  };
};

const exerciseOf = (code: number, all: Array<{ workout: Workout; date: string; sets: StrengthSetRow[] }>, from: string | null, local?: StrengthActionLocal): StrengthExerciseProgress => {
  const first = all[0]!.sets.find((set) => set.action_code === code) ?? all[0]!.sets[0]!;
  const selfWeight = bodyweight(code);
  const sessions = all.map((one) => sessionOf(one.workout, one.date, one.sets, selfWeight));
  const weighted = sessions.some((one) => one.topWeightKg !== null);
  const records: StrengthExerciseProgress['records'] = { maxWeight: null, bestSetVolume: null, bestSessionVolume: null, bestOneRepMax: null, maxReps: null, repsAtWeight: [] };
  sessions.forEach((session, index) => {
    const beat = (kind: StrengthRecordKind, old: StrengthRecord | null | undefined, value: number | null, weightKg: number | null, reps: number | null): StrengthRecord | null => {
      if (value === null || (old && value <= old.value)) return old ?? null;
      if (index > 0 && !session.newRecords.includes(kind)) session.newRecords.push(kind);
      return { value, workoutId: session.workoutId, date: session.date, weightKg, reps };
    };
    records.maxWeight = beat('max_weight', records.maxWeight, session.topWeightKg, session.topWeightKg, session.topWeightReps);
    records.bestSetVolume = beat('set_volume', records.bestSetVolume, session.bestSetVolumeKg, null, null);
    records.bestSessionVolume = beat('session_volume', records.bestSessionVolume, session.volumeKg, null, null);
    records.bestOneRepMax = beat('one_rep_max', records.bestOneRepMax, session.estimatedOneRepMaxKg, null, null);
    if (!weighted) records.maxReps = beat('max_reps', records.maxReps, session.maxReps, null, session.maxReps);
    for (const { weightKg, reps } of session.repsAt) {
      const old = records.repsAtWeight.find((one) => one.weightKg === weightKg);
      const next = !old
        ? { value: reps, workoutId: session.workoutId, date: session.date, weightKg, reps }
        : beat('reps_at_weight', old, reps, weightKg, reps)!;
      records.repsAtWeight = [...records.repsAtWeight.filter((one) => one !== old), next].sort((a, b) => b.weightKg! - a.weightKg!);
    }
  });
  const shown = sessions.filter((one) => !from || one.date >= from);
  const counts = new Map<number, number>();
  for (const { weightKg } of shown.flatMap((one) => one.repsAt)) counts.set(weightKg, (counts.get(weightKg) ?? 0) + 1);
  const muscleGroup = local?.muscleGroup ?? first.muscle_group ?? (code === 1107 ? 'back' : null);
  return {
    actionCode: code, sourceCodes: [...new Set(all.flatMap((one) => one.sets.map((set) => set.action_code)))].sort((a, b) => a - b),
    exerciseKey: first.exercise_key ?? null, exerciseName: first.exercise_name ?? null, alias: local?.alias ?? null,
    muscleGroup, secondaryMuscleGroups: (first.secondary_muscle_groups ?? []).filter((group) => group !== muscleGroup), muscleCorrected: !!local?.muscleGroup,
    selfWeight, weightUnit: weighted ? 'kg' : null, sessions: shown,
    commonWeightsKg: [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, 4).map(([kg]) => kg), records,
  };
};

const weeksOf = (sessions: Session[], exercises: StrengthExerciseProgress[], from: string | null, today: string): StrengthWeek[] => {
  if (!sessions.length) return [];
  const byCode = new Map(exercises.flatMap((exercise) => exercise.sourceCodes.map((code) => [code, exercise] as const)));
  const noon = (date: string) => new Date(`${date}T12:00:00`);
  const monday = (date: string) => dayKey(at(noon(date), -((noon(date).getDay() + 6) % 7)));
  const out: StrengthWeek[] = [];
  for (let start = monday(sessions[0]!.date); start <= sessions[sessions.length - 1]!.date; start = dayKey(at(noon(start), 7))) {
    const end = dayKey(at(noon(start), 6));
    const week = sessions.filter((one) => one.date >= start && one.date <= end);
    const muscles = new Map<string, StrengthWeek['muscles'][number]>();
    const row = (group: string) => {
      if (!muscles.has(group)) muscles.set(group, { muscleGroup: group, sets: 0, volumeKg: null, setsWithoutWeight: 0, secondarySets: 0 });
      return muscles.get(group)!;
    };
    for (const set of week.flatMap((one) => one.sets)) {
      const exercise = byCode.get(set.action_code);
      if (!exercise?.muscleGroup) continue;
      const main = row(exercise.muscleGroup);
      const kg = weightOf(set);
      main.sets += 1;
      if (kg === null) main.setsWithoutWeight += 1;
      else main.volumeKg = round((main.volumeKg ?? 0) + kg * set.reps, 2);
      for (const group of exercise.secondaryMuscleGroups) row(group).secondarySets += 1;
    }
    const loads = week.flatMap((one) => (one.workout.training_load ? [one.workout.training_load] : []));
    out.push({
      weekStart: start, weekEnd: end, partial: (!!from && from > start) || today < end, sessions: week.length,
      sessionsWithoutSets: week.filter((one) => !one.sets.length).length,
      muscles: [...muscles.values()].sort((a, b) => b.sets - a.sets || b.secondarySets - a.secondarySets),
      trainingLoad: loads.length ? loads.reduce((sum, load) => sum + load, 0) : null, trainingLoadSessions: loads.length,
    });
  }
  return out;
};

const build = (data: DemoData, days: number | null, locals: StrengthActionLocal[]): StrengthProgress => {
  const today = dayKey(data.now);
  const from = days ? dayKey(at(data.now, -(days - 1))) : null;
  const all = sessionsOf(data);
  const shown = all.filter((one) => !from || one.date >= from);
  const local = new Map(locals.map((one) => [one.actionCode, one]));
  const byAction = new Map<number, Array<{ workout: Workout; date: string; sets: StrengthSetRow[] }>>();
  for (const { workout, date, sets } of all) {
    const groups = new Map<number, StrengthSetRow[]>();
    for (const set of sets) {
      const code = local.get(set.action_code)?.mergeInto ?? set.action_code;
      groups.set(code, [...(groups.get(code) ?? []), set]);
    }
    for (const [code, list] of groups) byAction.set(code, [...(byAction.get(code) ?? []), { workout, date, sets: list }]);
  }
  const exercises = [...byAction].map(([code, list]) => exerciseOf(code, list, from, local.get(code)))
    .filter((exercise) => exercise.sessions.length)
    .sort((a, b) => b.sessions.length - a.sessions.length || a.actionCode - b.actionCode);
  const sets = shown.flatMap((one) => one.sets);
  return {
    startDate: from, endDate: today, oneRepMaxFormula: 'weight × (1 + reps / 30)', oneRepMaxMaxReps: 10,
    coverage: {
      sessions: shown.length, sessionsWithSets: shown.filter((one) => one.sets.length).length,
      missing: shown.filter((one) => !one.sets.length).reverse().map((one) => ({ workoutId: one.workout.workout_id, date: one.date, totalSets: one.totalSets })),
      sets: sets.length, setsWithoutWeight: sets.filter((set) => weightOf(set) === null).length, setsWithoutAction: 0, setsWithoutMuscle: 0,
      firstDate: shown[0]?.date ?? null, lastDate: shown[shown.length - 1]?.date ?? null, providers: { legacy: shown.length },
    },
    exercises,
    weeks: weeksOf(shown, exercises, from, today),
  };
};

/** 每场练了哪些动作（发牌用）。 */
export const demoLifts = (data: DemoData): Map<string, HandLift[]> => {
  const out = new Map<string, HandLift[]>();
  for (const exercise of build(data, null, []).exercises) {
    for (const session of exercise.sessions) {
      out.set(session.workoutId, [...(out.get(session.workoutId) ?? []), {
        action_code: exercise.actionCode, exercise_key: exercise.exerciseKey, exercise_name: exercise.exerciseName, alias: null,
        top_weight_kg: session.topWeightKg, top_weight_reps: session.topWeightReps, max_reps: session.maxReps, weight_unit: exercise.weightUnit,
        record: session.newRecords.some((kind) => kind !== 'reps_at_weight'),
      }]);
    }
  }
  return out;
};

export const createDemoStrength = (data: DemoData): Record<string, DemoHandler> => {
  /* 预置一个动作的本地别名（哑铃侧平举）；访客修改前随界面语言显示。 */
  let defaultAliasActive = true;
  let locals: StrengthActionLocal[] = [];
  const currentLocals = (): StrengthActionLocal[] => (
    defaultAliasActive
      ? [{ actionCode: 40, alias: demoText().strengthAlias, mergeInto: null, muscleGroup: null }, ...locals]
      : locals
  );
  return {
    strength_overview: (a): StrengthOverview => {
      const active = currentLocals();
      return { progress: build(data, (a.days as number | null) ?? null, active), locals: active };
    },
    strength_action_save: (a) => {
      const input = a.input as StrengthActionLocal;
      const alias = input.alias?.trim() || null;
      if (input.actionCode === 40) defaultAliasActive = false;
      locals = locals.filter((one) => one.actionCode !== input.actionCode);
      if (alias || input.mergeInto || input.muscleGroup) locals = [...locals, { ...input, alias }];
      return null;
    },
  };
};

/**
 * 力量进步的后端契约（`strength_overview` / `strength_action_save`，算法在 core 的 `strength_progress`）。
 * 重量一律千克；没有的就是 null，不补 0。
 */
export type StrengthRecordKind = 'max_weight' | 'set_volume' | 'session_volume' | 'one_rep_max' | 'reps_at_weight' | 'max_reps';

export interface StrengthRecord {
  value: number;
  workoutId: string;
  date: string;
  weightKg: number | null;
  reps: number | null;
}

export interface StrengthExerciseSession {
  workoutId: string;
  date: string;
  sets: number;
  reps: number;
  topWeightKg: number | null;
  topWeightReps: number | null;
  bestSetVolumeKg: number | null;
  volumeKg: number | null;
  /** 大于 0 时容量只是录了重量那几组的。 */
  setsWithoutWeight: number;
  estimatedOneRepMaxKg: number | null;
  maxReps: number;
  /** 重 → 轻。 */
  repsAt: Array<{ weightKg: number; reps: number }>;
  newRecords: StrengthRecordKind[];
}

export interface StrengthExerciseProgress {
  actionCode: number;
  /** 并到一起的各个 Zepp 原始动作编号（含自己）。 */
  sourceCodes: number[];
  exerciseKey: string | null;
  exerciseName: string | null;
  alias: string | null;
  muscleGroup: string | null;
  secondaryMuscleGroups: string[];
  muscleCorrected: boolean;
  selfWeight: boolean;
  /** 最近一次录重量用的单位；从没录过重量是 null。 */
  weightUnit: 'kg' | 'lb' | null;
  /** 旧 → 新。 */
  sessions: StrengthExerciseSession[];
  commonWeightsKg: number[];
  records: {
    maxWeight: StrengthRecord | null;
    bestSetVolume: StrengthRecord | null;
    bestSessionVolume: StrengthRecord | null;
    bestOneRepMax: StrengthRecord | null;
    maxReps: StrengthRecord | null;
    /** 重 → 轻。 */
    repsAtWeight: StrengthRecord[];
  };
}

export interface StrengthMuscleWeek {
  muscleGroup: string;
  sets: number;
  volumeKg: number | null;
  setsWithoutWeight: number;
  secondarySets: number;
}

export interface StrengthWeek {
  weekStart: string;
  weekEnd: string;
  partial: boolean;
  sessions: number;
  sessionsWithoutSets: number;
  muscles: StrengthMuscleWeek[];
  trainingLoad: number | null;
  trainingLoadSessions: number;
}

export interface StrengthProgress {
  startDate: string | null;
  endDate: string;
  oneRepMaxFormula: string;
  oneRepMaxMaxReps: number;
  coverage: {
    sessions: number;
    sessionsWithSets: number;
    /** 没有逐组记录的那几场，新 → 旧。 */
    missing: Array<{ workoutId: string; date: string; totalSets: number | null }>;
    sets: number;
    setsWithoutWeight: number;
    setsWithoutAction: number;
    setsWithoutMuscle: number;
    firstDate: string | null;
    lastDate: string | null;
    providers: Record<string, number>;
  };
  exercises: StrengthExerciseProgress[];
  weeks: StrengthWeek[];
}

/** 一个动作的本地修正；三项都空 = 没有修正。 */
export interface StrengthActionLocal {
  actionCode: number;
  alias: string | null;
  mergeInto: number | null;
  muscleGroup: string | null;
}

export interface StrengthOverview {
  progress: StrengthProgress;
  locals: StrengthActionLocal[];
}

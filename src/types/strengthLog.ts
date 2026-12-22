/* 手工录入力量训练的 IPC 类型，对应 src-tauri/crates/core/src/storage/strength_log.rs。 */
import type { StrengthSetRow } from './workout';

export type StrengthEquipment = 'bodyweight' | 'dumbbell' | 'barbell' | 'kettlebell' | 'band' | 'cable' | 'smith' | 'machine' | 'rings';

/** 可以选的一个动作。`pose` 为 null = 没有合适的剪影，界面改画部位。 */
export interface StrengthExercise {
  action_code: number;
  exercise_key: string | null;
  exercise_name: string | null;
  alias: string | null;
  muscle_group: string | null;
  secondary_muscle_groups: string[];
  self_weight: boolean;
  /** 只有中文名，别的界面语言不列。 */
  chinese_only: boolean;
  pose: string | null;
  equipment: StrengthEquipment | null;
  tilt: number;
  timed: boolean;
}

export interface RecentStrengthExercise {
  exercise: StrengthExercise;
  start_time: string;
  sets: StrengthSetRow[];
}

export interface StrengthPicker {
  exercises: StrengthExercise[];
  recent: RecentStrengthExercise[];
}

/** 交给后端的一组。负数编号的动作按名字认。 */
export interface StrengthLogSet {
  action_code: number;
  exercise_name: string | null;
  muscle_group: string | null;
  reps: number;
  weight_value: number | null;
  weight_unit: 'kg' | 'lb';
  duration_seconds: number | null;
  bodyweight: boolean;
}

export interface StrengthLogInput {
  id: number | null;
  start_time: string;
  end_time: string;
  sets: StrengthLogSet[];
}

export interface StrengthLog {
  id: number;
  start_time: string;
  end_time: string;
  workout_id: string;
  /** 记在已有的手表或导入记录上，没有另建一条。 */
  merged: boolean;
  sets: StrengthSetRow[];
}

export interface StrengthDayWorkout {
  workout_id: string;
  start_time: string;
  end_time: string;
  /** null = 手表同步来的。 */
  source: string | null;
  sets: number;
  log_id: number | null;
}

export interface StrengthLogDay {
  logs: StrengthLog[];
  workouts: StrengthDayWorkout[];
}

export interface StrengthTemplateExercise {
  sets: StrengthLogSet[];
}

export interface StrengthTemplate {
  id: number;
  name: string;
  exercises: StrengthTemplateExercise[];
  updated_at: string;
}

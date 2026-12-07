import { isFiniteNumber } from './format';
import { workoutLabel } from './labels';
import type { Workout } from '../types';

/**
 * A workout is safe to surface only when its identity and timestamp are
 * present, and at least one metric came from the source record. Empty decoder
 * shells must not become list rows or overview highlights.
 */
export const hasWorkoutIdentity = (workout: Partial<Workout>): boolean => {
  const hasType = typeof workout.workout_type === 'string' && workout.workout_type.trim().length > 0;
  const timestamp = typeof workout.start_time === 'string' ? Date.parse(workout.start_time) : Number.NaN;
  return hasType && Number.isFinite(timestamp);
};

export const workoutDurationMinutes = (workout: Partial<Workout>): number | null => {
  const start = typeof workout.start_time === 'string' ? Date.parse(workout.start_time) : Number.NaN;
  const end = typeof workout.end_time === 'string' ? Date.parse(workout.end_time) : Number.NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return (end - start) / 60_000;
};

export const hasWorkoutMetric = (workout: Partial<Workout>): boolean => {
  if (isFiniteNumber(workout.distance_meters) && workout.distance_meters > 0) return true;
  if (isFiniteNumber(workout.calories) && workout.calories > 0) return true;
  if (isFiniteNumber(workout.avg_hr) && workout.avg_hr > 0) return true;
  if (isFiniteNumber(workout.max_hr) && workout.max_hr > 0) return true;
  if (isFiniteNumber(workout.training_load) && workout.training_load > 0) return true;
  if (isFiniteNumber(workout.vo2max) && workout.vo2max > 0) return true;
  return workoutDurationMinutes(workout) !== null;
};

export const isDisplayableWorkout = (workout: Workout): boolean =>
  hasWorkoutIdentity(workout) && hasWorkoutMetric(workout);

export const displayableWorkouts = (workouts: Workout[]): Workout[] => workouts.filter(isDisplayableWorkout);

export const workoutDisplayType = (workout: Partial<Workout>): string =>
  (workout.effective_type || workout.user_override || workout.normalized_type || workout.workout_type || 'unknown')
    .trim()
    .toLowerCase();

export const workoutTypeKey = (workout: Workout): string => workoutDisplayType(workout);

/**
 * 一条运动记录该显示的名字。
 *
 * Zepp 的自定义训练模板给的是目录里没有的编号（真实反馈里是 12 和 226）。
 * 我们不猜这些编号是什么运动，但用户可以给编号起一次名字；起过名字的编号
 * 用用户的名字，没起过的继续如实显示「未识别运动（编号 N）」。
 */
export const workoutDisplayLabel = (workout: Partial<Workout>): string => {
  const key = workoutDisplayType(workout);
  const custom = workout.custom_label?.trim();
  if (custom && key.startsWith('unknown')) return custom;
  return workoutLabel(key);
};

/**
 * 列表和详情的标题：用户在 Zepp App 里给这次运动起的标题（`sport_title`，比如「下肢力量训练」）优先，
 * 没有才用运动类型名。类型本身不变，分组、图标、导出都还按类型走。
 */
export const workoutTitle = (workout: Partial<Workout>): string =>
  workout.sport_title?.trim() || workoutDisplayLabel(workout);

/** 时间线节点上的图标：力量类、骑行类各一枚，其余按跑步 / 户外画。 */
export const workoutIcon = (workout: Workout): 'body-activity' | 'outdoor-cycling' | 'outdoor-run' => {
  const key = workoutTypeKey(workout);
  if (/strength|weight|core|hiit|gym/.test(key)) return 'body-activity';
  if (/cycl|ride|bike|bmx|spinning/.test(key)) return 'outdoor-cycling';
  return 'outdoor-run';
};

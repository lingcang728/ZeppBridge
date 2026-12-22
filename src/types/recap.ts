import type { RouteShape } from './album';

/** 年度回顾（对应 Rust `storage/recap.rs`）。没有数据的项是 null。 */
export interface RecapWorkout {
  workout_id: string;
  date: string;
  kind: string;
  distance_m: number | null;
  seconds: number | null;
  ascent_m: number | null;
}

export interface RecapKind {
  kind: string;
  count: number;
  seconds: number;
  distance_m: number;
  longest: RecapWorkout | null;
}

export interface RecapDay {
  date: string;
  kind: string;
  count: number;
  seconds: number;
}

/** 点阵地图的一格（约 3°）：不含经纬度。 */
export interface RecapCell {
  column: number;
  row: number;
  count: number;
}

export interface YearRecap {
  year: number;
  in_progress: boolean;
  from: string;
  to: string;
  data_days: number;
  workouts: number;
  active_days: number;
  seconds: number;
  distance_m: number | null;
  ascent_m: number | null;
  calories: number | null;
  kinds: RecapKind[];
  days: RecapDay[];
  places: { tracks: number; places: number; cells: RecapCell[]; shapes: RouteShape[] };
  longest_time: RecapWorkout | null;
  most_ascent: RecapWorkout | null;
  steps_total: number | null;
  best_steps: { date: string; value: number } | null;
  sleep_avg_minutes: number | null;
  sleep_nights: number;
  resting_hr_avg: number | null;
  /** 每个钟点开始了几次运动，下标 0–23。 */
  start_hours: number[];
}

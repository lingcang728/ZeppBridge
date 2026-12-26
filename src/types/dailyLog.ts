/* 今日日记里自己写下的几样。形状与 core `storage::daily_log`、`insight::{deviation,day_links}` 一致。 */
import type { DrinkKind } from '../lib/caffeine';

export interface DrinkInput {
  /** RFC 3339，喝的时刻。 */
  drunk_at: string;
  kind: DrinkKind | 'water';
  name: string | null;
  volume_ml: number | null;
  caffeine_mg: number;
}
export interface Drink extends DrinkInput { id: number; date: string }

export interface DayNote {
  date: string;
  /** 1 很差 – 5 很好。 */
  mood: number | null;
  note: string | null;
}
export interface DayValue { date: string; value: number }

export type StateModeKind = 'sick' | 'rest';
export interface StateMode { mode: StateModeKind; start_date: string; end_date: string | null }

export interface DailyLog {
  /** 比要的那段多给前一天：昨晚那杯今天可能还没代谢完。 */
  drinks: Drink[];
  notes: DayNote[];
  intake_kcal: DayValue[];
  strength_minutes: DayValue[];
  half_life_hours: number;
  water_goal_ml: number | null;
  /** 没定过目标时用多少：女性 1600，其余 2000。 */
  water_goal_default_ml: number;
  /** 自己定的三种杯子各多少毫升；没定过是 null。 */
  water_cups_ml: number[] | null;
  show_cycle: boolean;
  /** 平时几点睡着（本地零点起的分钟数）；晚数不够是 null。 */
  usual_bedtime_minutes: number | null;
  state: StateMode | null;
}

export type DeviationLevel = 'learning' | 'usual' | 'watch' | 'marked';
export type DeviationReason = 'training_load' | 'late_night' | 'alcohol' | 'late_meal' | 'travel';
export type DeviationVerdict = 'unwell' | 'fine';

export interface DeviationSignal {
  metric: 'sleep_rhr' | 'sleep_hrv' | 'respiratory_rate' | 'skin_temp_readiness' | 'spo2_night_score';
  main: boolean;
  value: number;
  usual: number;
  z: number;
  off: boolean;
  two_nights: boolean;
}
export interface DeviationStatus {
  level: DeviationLevel;
  date: string | null;
  signals: DeviationSignal[];
  baseline_nights: number;
  needed_nights: number;
  reasons: DeviationReason[];
  quiet: boolean;
  feedback: DeviationVerdict | null;
  false_alarms_this_month: number;
}

export interface LinkOutcome { metric: 'sleep_score' | 'sleep_hrv' | 'sleep_rhr' | 'readiness'; delta: number; low: number; high: number; clear: boolean }
export interface DayLink { tag: string; days_with: number; days_without: number; outcomes: LinkOutcome[] }
export interface DayLinks { min_days: number; links: DayLink[] }

export interface EffortDay { date: string; trimp: number; percent: number | null }
export interface EffortReport { days: EffortDay[]; training_days: number; needed_days: number; no_heart_rate_basis: boolean }
export interface SleepNeed {
  nights: number;
  needed_nights: number;
  baseline_minutes: number | null;
  debt_minutes: number | null;
  load_minutes: number | null;
  total_minutes: number | null;
}
export interface CycleLog {
  days: string[];
  periods: number;
  needed_periods: number;
  usual_cycle_days: number | null;
  usual_period_days: number | null;
  cycle_day: number | null;
  next: { from: string; to: string } | null;
}

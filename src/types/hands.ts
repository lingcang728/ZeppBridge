/**
 * 首页建议卡与「按问题发牌」的后端契约（`suggestion_cards` / `card_hand_facts` / `card_hand_lines`）。
 *
 * 后端只给触发码和事实，句子由界面按语言写；发牌规则在 `lib/cards/hands/`。
 */

/** 一张建议卡。`key` 是「这一次」的身份：关掉以后同一个 key 不再出。 */
export type Suggestion =
  | {
    code: 'workout_done';
    key: string;
    workout_id: string;
    workout_type: string;
    start_time: string;
    distance_m: number | null;
    duration_s: number;
    /** 同类最近几次，新 → 旧，不含这一次。 */
    same_type_ids: string[];
  }
  | {
    code: 'sleep_poor';
    key: string;
    /** 醒来那天（本地日）。 */
    night: string;
    duration_min: number;
    baseline_duration_min: number;
    deep_min: number | null;
    baseline_deep_min: number | null;
    short: boolean;
    deep_low: boolean;
    baseline_nights: number;
  }
  | {
    code: 'long_idle';
    key: string;
    days: number;
    last_workout_id: string;
    last_workout_type: string;
    last_date: string;
  }
  | {
    code: 'week_review';
    /** 一周一张，带着那周的最后一天。 */
    key: string;
    /** 刚过完的那一周：周一、周日。 */
    week_start: string;
    week_end: string;
    headline: WeekHeadline;
  };

/** 上一周里和本人此前 28 天相比变化最大的一件事。没有够用的基线时只有现状（后三项一起为 null）。 */
export interface WeekHeadline {
  metric: string;
  unit: string;
  value: number;
  baseline: number | null;
  delta_percent: number | null;
  direction: 'higher' | 'lower' | 'same' | null;
  days: number;
}

export type SuggestionCode = Suggestion['code'];

export interface HandWorkout {
  workout_id: string;
  workout_type: string;
  start_time: string;
  /** 本地日。 */
  date: string;
  distance_m: number | null;
  duration_s: number;
  avg_hr: number | null;
  training_load: number | null;
  /** 比赛记录里挂了这一次。 */
  race: boolean;
  /** `[纬度, 经度]`，没有轨迹就是 null。 */
  start: [number, number] | null;
  end: [number, number] | null;
  /** 力量训练里练了哪些动作；不是力量、或没有逐组记录就没有。 */
  lifts?: HandLift[];
}

/** 一次力量训练里的一个动作。 */
export interface HandLift {
  action_code: number;
  exercise_key: string | null;
  exercise_name: string | null;
  /** 用户起的本地名。 */
  alias: string | null;
  top_weight_kg: number | null;
  top_weight_reps: number | null;
  max_reps: number;
  weight_unit: 'kg' | 'lb' | null;
  /** 这一场刷新了这个动作的纪录。 */
  record: boolean;
}

/** 一晚（按醒来那天）。哪一项没有就是 null，不补 0。 */
export interface HandNight {
  date: string;
  duration_min: number | null;
  deep_min: number | null;
  hrv: number | null;
  resting_hr: number | null;
}

export interface HandFacts {
  today: string;
  /** 旧 → 新。 */
  workouts: HandWorkout[];
  /** 旧 → 新。 */
  nights: HandNight[];
}

export interface HandLines {
  workout_id: string;
  route: Array<[number, number]>;
  hr: number[];
}

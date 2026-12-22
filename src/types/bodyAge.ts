/* 身体年龄与血检年龄（core 的 insight::body_age、storage::body_age）。 */

export type AgeFactor = 'sleep' | 'steps' | 'aerobic' | 'strength' | 'vo2max' | 'resting_hr';
export type BodyAgeSex = 'male' | 'female' | 'unspecified';

export interface BodyAgeSettings {
  /** `YYYY-MM`。 */
  birthMonth: string | null;
  sex: BodyAgeSex | null;
  windowDays: number;
  excluded: AgeFactor[];
  /** 「力量训练都会记录」。没问过是 null，按缺失算。 */
  strengthConfirmed: boolean | null;
}

export type BodyAgeStatus = 'ready' | 'needs_profile' | 'age_out_of_range' | 'not_enough_data';
export type AgeFactorStatus = 'counted' | 'excluded' | 'unconfirmed' | 'too_few_days' | 'stale' | 'no_data';
export type AgePartKey =
  | 'sleep_duration' | 'daily_steps' | 'aerobic_volume' | 'vigorous_share' | 'strength_minutes' | 'vo2max' | 'resting_hr';

export interface AgeFactorPart {
  part: AgePartKey;
  value: number;
  /** 同龄人的典型值；还没填年龄性别时为空。 */
  typical: number | null;
  unit: string;
  /** 这一项让估算年龄变化几岁；只有计入的面才有。 */
  years: number | null;
}

export interface AgeFactorReport {
  factor: AgeFactor;
  status: AgeFactorStatus;
  /** 正 = 让年龄变大，负 = 变小；没计入是 null。 */
  years: number | null;
  parts: AgeFactorPart[];
  daysUsed: number;
  /** 到这么多天，这一面才按满分计；最大摄氧量不按天数，是 0。 */
  daysFull: number;
  daysNeeded: number;
  /** 0–1。 */
  coverage: number;
  lastDate: string | null;
  /** 首项读数从低到高时对应的岁数。 */
  curve: Array<[number, number]>;
}

export interface BodyAgeReport {
  modelVersion: string;
  status: BodyAgeStatus;
  asOf: string;
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  /** 实际用的设置：比存下的多出「参与分析」里关掉的那几项。 */
  settings: BodyAgeSettings;
  actualAge: number | null;
  estimatedAge: number | null;
  differenceYears: number | null;
  range: [number, number] | null;
  capped: boolean;
  completeness: number;
  completenessLevel: 'high' | 'medium' | 'low';
  factors: AgeFactorReport[];
  recent: {
    windowDays: number;
    estimatedAge: number;
    /** 近 30 天 − 主窗口；负 = 最近更年轻。 */
    differenceYears: number;
    movers: Array<[AgeFactor, number]>;
  } | null;
  sleepRegularity: { sri: number; pairedDays: number } | null;
}

/** 一次体检里用得到的 9 项（单位在名字里；CRP 是 mg/L）。 */
export interface LabValues {
  albuminGL: number;
  creatinineUmolL: number;
  glucoseMmolL: number;
  crpMgL: number;
  lymphocytePct: number;
  mcvFl: number;
  rdwPct: number;
  alpUL: number;
  wbc10e9L: number;
}

export interface BloodTest {
  id: number;
  drawnOn: string;
  values: LabValues;
  /** 抽血那天的实际年龄；没填出生年月是 null。 */
  actualAge: number | null;
  bloodAge: number | null;
}

export interface BodyAgeOverview {
  report: BodyAgeReport;
  settings: BodyAgeSettings;
  /** 还没填出生年月时的建议年份，要用户确认。 */
  birthYearHint: number | null;
  bloodTests: BloodTest[];
  /** 生病或休养期间，数字先不跟着每周更新。 */
  paused: 'sick' | 'rest' | null;
}

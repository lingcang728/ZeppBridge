/**
 * 训练计划 vs 实跑执行对账纯函数库：
 * - 提取计划主段的目标心率区间与时长（跳过热身/放松，避免热身拉低主段心率目标）
 * - 按本地日期 + 运动大类对齐已完成运动，计算时长达成率、心率落点偏差与轻松跑灰区标记
 * - 汇总整周执行情况，供周视图、计划留档与「让 AI 重调下周」消费
 */
import type { Workout } from '../types';
import type { PlanStep, PlanStepNode, PlanWorkout } from '../types/trainingPlan';

export type PlanIntent = 'easy' | 'tempo' | 'interval' | 'other';
export type ExecutionStatus = 'upcoming' | 'missed' | 'on_target' | 'too_hard' | 'too_easy' | 'done';

export interface PlanTargetSummary {
  plannedSeconds: number;
  plannedMeters: number;
  hrLow: number | null;
  hrHigh: number | null;
  intent: PlanIntent;
}

export interface PlanExecutionRow<T extends PlanWorkout = PlanWorkout> {
  planned: T;
  actual: Workout | null;
  target: PlanTargetSummary;
  status: ExecutionStatus;
  durationPct: number | null;
  actualHr: number | null;
  /** 超出上限为正，低于下限为负，达标为 0，无目标或未跑为 null。 */
  hrDeltaBpm: number | null;
  /** 原定轻松跑/有氧跑却跑超目标上限（典型 Z3 灰区）。 */
  greyZone: boolean;
}

export interface PlanWeekExecutionSummary {
  total: number;
  completed: number;
  missed: number;
  onTarget: number;
  tooHard: number;
  tooEasy: number;
  greyZoneCount: number;
  avgOverBpm: number | null;
}

const DEFAULT_PACE_SEC_PER_KM = 360;

const flattenSteps = (nodes: readonly PlanStepNode[]): PlanStep[] => {
  const out: PlanStep[] = [];
  for (const node of nodes) {
    if (node.type === 'repeat') {
      const times = Math.max(1, Math.round(node.times));
      for (let i = 0; i < times; i += 1) {
        out.push(...node.steps);
      }
    } else {
      out.push(node);
    }
  }
  return out;
};

const stepSeconds = (step: PlanStep): number => {
  if (step.length.type === 'time') return Math.max(0, step.length.seconds);
  if (step.length.type === 'distance') return Math.round((step.length.meters / 1000) * DEFAULT_PACE_SEC_PER_KM);
  return 0;
};

const stepMeters = (step: PlanStep): number => (step.length.type === 'distance' ? Math.max(0, step.length.meters) : 0);

/** 提取计划课表的主段目标心率区间与时长。 */
export const extractPlanTarget = (workout: PlanWorkout): PlanTargetSummary => {
  const flat = flattenSteps(workout.steps);
  const plannedSeconds = flat.reduce((sum, s) => sum + stepSeconds(s), 0);
  const plannedMeters = flat.reduce((sum, s) => sum + stepMeters(s), 0);
  const hasInterval = workout.steps.some((n) => n.type === 'repeat')
    || flat.some((s) => s.intensity === 'interval');

  const workSteps = flat.filter((s) => (s.intensity === 'active' || s.intensity === 'interval') && s.target.type === 'heart_rate');
  const hrSteps = workSteps.length ? workSteps : flat.filter((s) => s.target.type === 'heart_rate');

  let hrLow: number | null = null;
  let hrHigh: number | null = null;
  if (hrSteps.length) {
    let wSum = 0;
    let lowSum = 0;
    let highSum = 0;
    for (const step of hrSteps) {
      if (step.target.type !== 'heart_rate') continue;
      const w = Math.max(60, stepSeconds(step));
      wSum += w;
      lowSum += step.target.low * w;
      highSum += step.target.high * w;
    }
    if (wSum > 0) {
      hrLow = Math.round(lowSum / wSum);
      hrHigh = Math.round(highSum / wSum);
    }
  }

  let intent: PlanIntent = 'other';
  if (hasInterval) intent = 'interval';
  else if (workout.sport === 'running' && hrHigh != null && hrHigh <= 150) intent = 'easy';
  else if (workout.sport === 'running' && hrLow != null && hrLow >= 148) intent = 'tempo';

  return { plannedSeconds, plannedMeters, hrLow, hrHigh, intent };
};

const sportCompatible = (planSport: string, actualType: string): boolean => {
  const p = planSport.toLowerCase();
  const a = actualType.toLowerCase();
  if (p === 'running') return ['running', 'run', 'treadmill', 'trail_running'].includes(a);
  if (p === 'cycling') return ['cycling', 'outdoor_cycling', 'indoor_cycling'].includes(a);
  if (p.includes('swim')) return a.includes('swim');
  return p === a;
};

const localDateOf = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const reconcilePlanWorkout = <T extends PlanWorkout>(
  planned: T,
  actual: Workout | null,
  today: string,
): PlanExecutionRow<T> => {
  const target = extractPlanTarget(planned);
  if (planned.date > today && !actual) {
    return { planned, actual: null, target, status: 'upcoming', durationPct: null, actualHr: null, hrDeltaBpm: null, greyZone: false };
  }
  if (!actual) {
    return {
      planned,
      actual: null,
      target,
      status: planned.date === today ? 'upcoming' : 'missed',
      durationPct: null,
      actualHr: null,
      hrDeltaBpm: null,
      greyZone: false,
    };
  }
  const durationPct = target.plannedSeconds > 0 && actual.moving_seconds != null
    ? Math.round((actual.moving_seconds / target.plannedSeconds) * 100)
    : null;
  const actualHr = actual.avg_hr != null ? Math.round(actual.avg_hr) : null;

  if (actualHr == null || target.hrLow == null || target.hrHigh == null) {
    return { planned, actual, target, status: 'done', durationPct, actualHr, hrDeltaBpm: null, greyZone: false };
  }

  let status: ExecutionStatus = 'on_target';
  let hrDeltaBpm = 0;
  if (actualHr > target.hrHigh + 2) {
    status = 'too_hard';
    hrDeltaBpm = actualHr - target.hrHigh;
  } else if (actualHr < target.hrLow - 3) {
    status = 'too_easy';
    hrDeltaBpm = actualHr - target.hrLow;
  }

  return {
    planned,
    actual,
    target,
    status,
    durationPct,
    actualHr,
    hrDeltaBpm,
    greyZone: target.intent === 'easy' && status === 'too_hard',
  };
};

/**
 * 一条实际运动只认给一条计划。同一天排了两条同类训练时按时长配：哪一对最接近先认哪一对，
 * 不按计划里的先后抢（以前最长的那次运动总是给了排在前面的那条，另一条就写成没练）。
 */
export const matchPlanExecutions = <T extends PlanWorkout>(
  planWorkouts: readonly T[],
  actualWorkouts: readonly Workout[],
  today: string,
): PlanExecutionRow<T>[] => {
  const byDay = new Map<string, Workout[]>();
  for (const w of actualWorkouts) {
    const date = localDateOf(w.start_time);
    byDay.set(date, [...(byDay.get(date) ?? []), w]);
  }
  const pairs = planWorkouts.flatMap((planned, index) => {
    const { plannedSeconds } = extractPlanTarget(planned);
    return (byDay.get(planned.date) ?? [])
      .filter((w) => sportCompatible(planned.sport, w.effective_type || w.workout_type))
      .map((actual) => ({
        index,
        actual,
        seconds: actual.moving_seconds ?? 0,
        gap: plannedSeconds > 0 ? Math.abs((actual.moving_seconds ?? 0) - plannedSeconds) : Number.MAX_SAFE_INTEGER,
      }));
  }).sort((a, b) => a.gap - b.gap || a.index - b.index || b.seconds - a.seconds);
  const used = new Set<string>();
  const taken = new Map<number, Workout>();
  for (const { index, actual } of pairs) {
    if (taken.has(index) || used.has(actual.workout_id)) continue;
    taken.set(index, actual);
    used.add(actual.workout_id);
  }
  return planWorkouts.map((planned, index) => reconcilePlanWorkout(planned, taken.get(index) ?? null, today));
};

export const summarizePlanExecution = <T extends PlanWorkout>(
  rows: readonly PlanExecutionRow<T>[],
): PlanWeekExecutionSummary => {
  const past = rows.filter((r) => r.status !== 'upcoming');
  const completed = past.filter((r) => r.actual != null);
  const onTarget = completed.filter((r) => r.status === 'on_target').length;
  const tooHardRows = completed.filter((r) => r.status === 'too_hard');
  const tooEasy = completed.filter((r) => r.status === 'too_easy').length;
  const greyZoneCount = completed.filter((r) => r.greyZone).length;
  const overs = tooHardRows.map((r) => r.hrDeltaBpm).filter((v): v is number => v != null && v > 0);
  const avgOverBpm = overs.length ? Math.round(overs.reduce((a, b) => a + b, 0) / overs.length) : null;
  return {
    total: past.length,
    completed: completed.length,
    missed: past.filter((r) => r.status === 'missed').length,
    onTarget,
    tooHard: tooHardRows.length,
    tooEasy,
    greyZoneCount,
    avgOverBpm,
  };
};

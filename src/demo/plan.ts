/**
 * 演示里的训练计划：一份「AI 排的下一周」草稿 + 手表上已经发过的几天，日期都从今天往后排。
 *
 * 校验不在这里重做（那是 Rust 的事）：草稿预览是写好的——其中一天带一条「名字太长」的提醒，
 * 为的是让访客看到界面怎么说清「能发，但手表列表里会被截断」。
 */
import { at, dayKey, iso } from './rng';
import { demoText } from './texts';
import { targetText } from '../lib/trainingPlan/edit';
import type { FeedbackRating, PlanHistoryEntry, PlanHistoryWorkout } from '../types/feedback';
import type {
  PlanDayPreview, PlanDraftPreview, PlanPublishAction, PlanPublishRecord, PlanPublishResult,
  PlanStepNode, PlanWorkout, TrainingPlanState,
  PlanDocument, PlanStepInput, PlanStep, PlanTarget,
} from '../types/trainingPlan';

const hr = (low: number, high: number) => ({ type: 'heart_rate' as const, low, high });
const step = (intensity: 'warmup' | 'active' | 'interval' | 'recovery' | 'cooldown', seconds: number, low: number, high: number): PlanStepNode =>
  ({ type: 'step', intensity, length: { type: 'time', seconds }, target: hr(low, high) });
const bare = (intensity: 'interval' | 'recovery', seconds: number, low: number, high: number) =>
  ({ intensity, length: { type: 'time' as const, seconds }, target: hr(low, high) });

const easy = (): PlanStepNode[] => [step('warmup', 360, 105, 125), step('active', 1980, 130, 148), step('cooldown', 360, 100, 120)];
const intervals = (): PlanStepNode[] => [
  step('warmup', 720, 110, 130),
  { type: 'repeat', times: 5, steps: [bare('interval', 180, 160, 172), bare('recovery', 120, 120, 140)] },
  step('cooldown', 480, 100, 125),
];
const tempo = (): PlanStepNode[] => [step('warmup', 600, 110, 130), step('active', 1500, 150, 162), step('cooldown', 600, 100, 120)];
const ride = (): PlanStepNode[] => [step('active', 2700, 110, 130)];
const longRun = (): PlanStepNode[] => [
  step('warmup', 480, 105, 125),
  { type: 'step', intensity: 'active', length: { type: 'distance', meters: 12000 }, target: hr(130, 150) },
  step('cooldown', 480, 100, 120),
];

export interface DemoPlan {
  state(): TrainingPlanState;
  preview(): PlanDraftPreview;
  saveDraft(document?: PlanDocument): string;
  discard(): boolean;
  updateDraft(document: PlanDocument): boolean;
  publish(action: PlanPublishAction, confirmClear: boolean): PlanPublishResult;
  setAiPublish(allowed: boolean): boolean;
}

const writtenStep = (node: PlanStepNode | PlanStep): PlanStepInput => 'type' in node && node.type === 'repeat'
  ? { repeat: node.times, steps: node.steps.map(writtenStep) }
  : (() => { const s = node as PlanStep; return { kind: s.intensity, duration: s.length.type === 'time' ? `${s.length.seconds}s` : `${s.length.meters}m`, target: targetText(s.target) }; })();
const readTarget = (text = ''): PlanTarget => {
  const [, kind, from = '', to = ''] = /^(hr|pace|power)\s+([\d:]+)\s*-\s*([\d:]+)/.exec(text) ?? [];
  const seconds = (pace: string) => pace.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  if (kind === 'pace') return { type: 'pace', fast: seconds(from), slow: seconds(to) };
  if (kind === 'power') return { type: 'power', low: Number(from), high: Number(to) };
  return kind ? hr(Number(from), Number(to)) : { type: 'open' };
};
const readStep = (input: PlanStepInput): PlanStepNode => {
  if ('repeat' in input) return { type: 'repeat', times: input.repeat, steps: input.steps.map(readStep).flatMap(n => n.type === 'step' ? [n] : n.steps) };
  const amount = Number.parseFloat(input.duration), distance = /(?:km|\d+m)$/.test(input.duration);
  const target = readTarget(input.target);
  return { type: 'step', intensity: input.kind as PlanStep['intensity'], length: distance ? { type: 'distance', meters: amount * (input.duration.endsWith('km') ? 1000 : 1) } : { type: 'time', seconds: amount * (input.duration.includes('min') ? 60 : 1) }, target, note: input.note };
};

export const createDemoPlan = (now: Date): DemoPlan => {
  const day = (offset: number) => dayKey(at(now, offset));
  const w = (offset: number, sport: PlanWorkout['sport'], name: string, steps: PlanStepNode[]): PlanWorkout =>
    ({ date: day(offset), sport, variant: 'outdoor', name, steps });

  /* 训练名取自"被问到的那一刻"的界面语言：访客中途换了语言，下一次读到的就是新语言。
     已经"发出去"的那几条停在发出去那一刻的名字，和真账本一样。 */
  const build = () => {
    const text = demoText();
    const easy1 = w(1, 'running', text.easyRun, easy());
    const ride2 = w(2, 'cycling', text.recoveryRide, ride());
    const tempo3 = w(3, 'running', text.tempoRun, tempo());
    const intervals5 = w(5, 'running', text.intervals, intervals());
    const long6 = w(6, 'running', text.longRun, longRun());
    const easy7 = w(7, 'running', text.easyRun, easy());
    // 草稿只改第四天以后：概览「接下来」读的是手表上那份，计划页摆的是草稿，头三天两边是同一批训练。
    return {
      proposed: [easy1, ride2, tempo3, intervals5, long6, easy7],
      onWatch: [easy1, ride2, tempo3, w(4, 'running', text.easyRun, easy()), w(5, 'running', text.tempoRun, tempo())],
    };
  };

  let sent: PlanWorkout[] | null = null;
  let record: PlanPublishRecord | null = {
    id: 1, batch_id: 1, kind: 'publish', role: 'window', window_start: day(0), workout_count: 5, state: 'sent', http_status: 200, error_code: null,
    undone: false, created_at: iso(new Date(now.getTime() - 3_700_000)), finished_at: iso(new Date(now.getTime() - 3_690_000)),
  };
  let draftOpen = true;
  let canUndo = true;
  let edited: PlanDocument | null = null;
  let aiMayPublish = false;
  let previous: PlanWorkout[] | null = null;
  const applyEdits = (b: ReturnType<typeof build>): PlanWorkout[] => edited ? edited.workouts.map(input => ({ ...input, sport: input.sport as PlanWorkout['sport'], variant: input.variant as PlanWorkout['variant'], steps: input.steps.map(readStep) })) : b.proposed;
  const initialSent = (b: ReturnType<typeof build>): PlanWorkout[] => b.onWatch;

  /** 逐天对比手表上那份和草稿。 */
  const days = (b: ReturnType<typeof build>): PlanDayPreview[] => {
    const was = sent ?? initialSent(b), next = applyEdits(b);
    return [...new Set([...Array.from({ length: 8 }, (_, i) => day(i)), ...next.map((w) => w.date)])].sort().map((date) => {
      const before = was.filter((w) => w.date === date), after = next.filter((w) => w.date === date);
      const change = !before.length ? (after.length ? 'added' : 'rest') : !after.length ? 'removed' : JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : 'replaced';
      return { date, before, after, change };
    });
  };

  return {
    state: () => {
      const b = build();
      return {
        window: { start: day(0) },
        sent: sent ?? initialSent(b),
        planned: sent ?? initialSent(b),
        uncertain: false,
        last_publish: record,
        last_batch: record ? [record] : [],
        weeks: [{ start: day(0), planned: (sent ?? initialSent(b)).length, sent: (sent ?? initialSent(b)).length, state: 'in_sync', error_code: null }],
        can_undo: canUndo,
        ai_may_publish: aiMayPublish,
        drafts: draftOpen ? [{
          id: 'demo-draft', origin: 'ai_paste', status: 'open', created_at: iso(now), updated_at: iso(now),
          document: edited ?? { format: 'zeppbridge-plan/3', from: day(1), to: day(7), workouts: b.proposed.map((item) => ({ date: item.date, sport: item.sport, name: item.name, focus: item.focus, description: item.description, steps: item.steps.map(writtenStep) })) },
        }] : [],
      };
    },
    preview: () => {
      const b = build();
      return {
        check: {
          from: day(1), to: day(7), workouts: applyEdits(b),
          issues: applyEdits(b).flatMap((workout, index) => [...workout.name].length > 14 ? [{ severity: 'warning' as const, workout: index, message: '', message_code: 'ui.training_plan.issue.name_truncated', params: { max: 14 } }] : []),
        },
        window: { start: day(0) },
        days: days(b),
      };
    },
    saveDraft: (document) => { if (document) edited = structuredClone(document); draftOpen = true; return 'demo-draft'; },
    setAiPublish: (allowed) => { aiMayPublish = allowed; return allowed; },
    discard: () => { draftOpen = false; return true; },
    updateDraft: (document) => { edited = JSON.parse(JSON.stringify(document)); return true; },
    publish: (action, confirmClear) => {
      const b = build();
      // 演示账本永远是「已送达」，没有要补发的周。
      if (action.kind === 'resend') return { outcome: { outcome: 'not_needed' }, record: null, records: [] };
      if (action.kind === 'undo') {
        canUndo = false;
        sent = previous ?? initialSent(b);
        record = record && { ...record, id: 3, batch_id: 3, kind: 'undo' };
        return { outcome: { outcome: 'send', batch_id: 3, sends: [] }, record, records: record ? [record] : [] };
      }
      if (action.kind === 'clear') {
        if (!confirmClear) return { outcome: { outcome: 'needs_clear_confirmation' }, record: null, records: [] };
        previous = sent ?? initialSent(b);
        sent = [];
        record = record && { ...record, id: 4, batch_id: 4, kind: 'clear', role: 'clear', workout_count: 0 };
        return { outcome: { outcome: 'send', batch_id: 4, sends: [] }, record, records: record ? [record] : [] };
      }
      draftOpen = false;
      canUndo = true;
      previous = sent ?? initialSent(b);
      sent = applyEdits(b);
      record = {
        id: 2, batch_id: 2, kind: 'publish', role: 'window', window_start: day(0), workout_count: sent.length, state: 'sent', http_status: 200, error_code: null,
        undone: false, created_at: iso(new Date()), finished_at: iso(new Date()),
      };
      return { outcome: { outcome: 'send', batch_id: 2, sends: [] }, record, records: [record] };
    },
  };
};

/* 计划履历：现在这批 + 之前两批。练过的那几次带着跑后打分；有一次没打分（如实空着）；
   两周前那批被上周那批替换掉了一条。若传入演示运动列表，则对齐上周真实存在的跑步日期，
   好让执行对账清晰展示「达标 / 轻松跑偏高进灰区 / 未跑」三种真实状态。 */
export const demoPlanHistory = (
  now: Date,
  current: TrainingPlanState,
  workouts: readonly import('../types').Workout[] = [],
): PlanHistoryEntry[] => {
  const text = demoText();
  const day = (offset: number) => dayKey(at(now, offset));
  let next = 100;
  const doneAt = (date: string, sport: PlanWorkout['sport'], name: string, steps: PlanStepNode[], rating: FeedbackRating | null): PlanHistoryWorkout =>
    ({ date, sport, variant: 'outdoor', name, steps, plan_workout_id: next++, rating });
  /** 那天真跑过才有打分：没练的不会有。 */
  const done = (offset: number, sport: PlanWorkout['sport'], name: string, steps: PlanStepNode[], rating: FeedbackRating): PlanHistoryWorkout =>
    doneAt(day(offset), sport, name, steps, workouts.some((w) => w.effective_type === sport && dayKey(new Date(w.start_time)) === day(offset)) ? rating : null);
  const record = (id: number, offset: number, count: number): PlanPublishRecord => ({
    id, batch_id: id, kind: 'publish', role: 'window', window_start: day(offset), workout_count: count, state: 'sent', http_status: 200, error_code: null,
    undone: false, created_at: iso(at(now, offset - 1, 21, 4)), finished_at: iso(at(now, offset - 1, 21, 5)) });

  const today = day(0);
  const weekAgo = day(-7);
  const recentRuns = workouts
    .filter((w) => w.effective_type === 'running' && dayKey(new Date(w.start_time)) < today && dayKey(new Date(w.start_time)) >= weekAgo)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  // 按真实的强度属性配对：高心率间歇/节奏配节奏跑、低心率慢跑配轻松跑、长距离配长距离慢跑，避免张冠李戴。
  const hardRun = recentRuns.find((w) => new Date(w.start_time).getDay() === 3) ?? recentRuns.find((w) => (w.avg_hr ?? 0) >= 150);
  const dayOf = (w: import('../types').Workout) => dayKey(new Date(w.start_time));
  // 一天只排一条：两条挤在同一天，只有一次运动时就会有一条没练、却又打了分。
  const longRunActual = recentRuns.find((w) => (w.distance_meters ?? 0) >= 9500 && (!hardRun || dayOf(w) !== dayOf(hardRun)));
  const easyRunActual = recentRuns.find((w) => [hardRun, longRunActual].every((other) => !other || dayOf(w) !== dayOf(other)));

  // 先占住真有运动的日子，没对上的再挑空着的日子。
  const usedDates = new Set([hardRun, easyRunActual, longRunActual].flatMap((w) => (w ? [dayOf(w)] : [])));
  const place = (run: import('../types').Workout | undefined, offsets: number[]) => {
    const date = run ? dayOf(run) : offsets.map(day).find((d) => !usedDates.has(d)) ?? day(offsets[0]!);
    usedDates.add(date);
    return date;
  };
  const hardDate = place(hardRun, [-5, -3, -6, -2]);
  const easyDate = place(easyRunActual, [-4, -2, -6, -3]);
  const longDate = place(longRunActual, [-1, -6, -2, -7]);
  // 轻松跑设合理偏紧上限（比实际均心率低 7 bpm），展示真实的「轻松跑略超上限进灰区」；节奏跑与长距离均达标。
  const easyCap = easyRunActual?.avg_hr ? Math.max(120, Math.round(easyRunActual.avg_hr) - 7) : 130;
  const easyOvershoot = (): PlanStepNode[] => [
    step('warmup', 360, 102, 118),
    step('active', 1980, easyCap - 12, easyCap),
    step('cooldown', 360, 100, 115),
  ];
  const missedDate = place(undefined, [-2, -3, -5, -6]);

  const entries: PlanHistoryEntry[] = [
    {
      record: record(-1, -7, 4),
      origin: 'ai_paste',
      summary: text.planSummary,
      replaced: 0,
      workouts: [
        doneAt(hardDate, 'running', text.tempoRun, tempo(), hardRun ? 4 : null),
        doneAt(easyDate, 'running', text.easyRun, easyOvershoot(), easyRunActual ? 3 : null),
        doneAt(missedDate, 'running', text.easyRun, easy(), null),
        doneAt(longDate, 'running', text.longRun, longRun(), longRunActual ? 3 : null),
      ].sort((a, b) => a.date.localeCompare(b.date)),
    },
    {
      record: record(-2, -14, 3),
      origin: 'user',
      summary: null,
      replaced: 1,
      workouts: [done(-13, 'running', text.easyRun, easy(), 2), done(-11, 'running', text.intervals, intervals(), 5), done(-9, 'running', text.easyRun, easy(), 3)],
    },
  ];
  if (current.last_publish) entries.unshift({ record: current.last_publish, origin: 'ai_paste', summary: null, replaced: 0,
    workouts: current.sent.map(w => ({ ...w, plan_workout_id: next++, rating: null })) });
  return entries;
};

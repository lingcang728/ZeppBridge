/**
 * 「今天」那一叠卡的回应：点完卡就走，原位留一条「已记下 · 撤销」，五秒内能真的撤回。
 *
 * - 后端能清掉的（偏离提醒）当场写、撤销时清掉；清不掉的（打分、别问了、记住 / 不要）先不写，
 *   五秒后才写进库，期间撤销等于从没写过。
 * - 等着写的同时放在浏览器存储里：离开概览、藏起窗口、关窗前立刻写；没来得及写就被关掉的，下次打开先补写。
 */
import { shallowRef } from 'vue';
import { backend } from '../lib/bridge';
import { dayKey } from '../lib/aiTask/bridgeScale';
import type { FeedbackInput } from '../types/feedback';

export type HeldWrite =
  | { kind: 'feedback_save'; input: FeedbackInput }
  | { kind: 'feedback_dismiss'; id: string }
  | { kind: 'feedback_snooze'; day: string }
  | { kind: 'journal_dismiss'; day: string }
  | { kind: 'journal_snooze'; day: string }
  | { kind: 'coach_decide'; id: number; accept: boolean };

const KEY = 'zeppbridge-held-answers';
const UNDO_MS = 5000;

const run = (write: HeldWrite): Promise<unknown> => {
  switch (write.kind) {
    case 'feedback_save': return backend.workoutFeedbackSave(write.input);
    case 'feedback_dismiss': return backend.workoutFeedbackDismiss(write.id);
    case 'feedback_snooze': return backend.workoutFeedbackSnooze();
    case 'journal_dismiss': return backend.sleepJournalDismiss();
    case 'journal_snooze': return backend.sleepJournalSnooze();
    case 'coach_decide': return backend.coachNoteDecide(write.id, write.accept);
  }
};

const readHeld = (): HeldWrite[] => {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const waiting = new Map<HeldWrite['kind'], HeldWrite>();
const persist = () => {
  try { window.localStorage.setItem(KEY, JSON.stringify([...waiting.values()])); } catch { /* 存不下：本次运行里照样会写 */ }
};

/** 先记着不写；同一种的后一次盖掉前一次。 */
export const hold = (write: HeldWrite) => { waiting.set(write.kind, write); persist(); };
export const isHeld = (kind: HeldWrite['kind']) => waiting.has(kind);
const drop = (kind: HeldWrite['kind']) => { waiting.delete(kind); persist(); };
/** 现在就写；没有在等的当作写好了。 */
export const release = async (kind: HeldWrite['kind']): Promise<boolean> => {
  const write = waiting.get(kind);
  if (!write) return true;
  waiting.delete(kind);
  try {
    await run(write);
    return true;
  } catch {
    return false;
  } finally {
    persist();
  }
};

let replay: Promise<void> | null = null;
/** 上次没来得及写的先补上，各张卡读「该不该问」之前等它。「今天别问」这类过了那天就没意义，丢掉。 */
export const replayHeld = (): Promise<void> => replay ??= (async () => {
  const today = dayKey(new Date());
  for (const write of readHeld()) {
    if ('day' in write && write.day !== today) continue;
    await run(write).catch(() => undefined);
  }
  persist();
})();

export interface Answer {
  /** 哪张卡。 */
  card: string;
  /** 卡从那一叠里拿走 / 放回来（只改界面状态）。 */
  hide: () => unknown;
  restore: () => unknown;
  /** 五秒后才写的那一条。 */
  write?: HeldWrite;
  /** 已经写进去的，撤销时清掉。 */
  revert?: () => Promise<unknown>;
  /** 写好以后（比如问后端还有没有下一条）。 */
  after?: () => unknown;
}
/** 还能撤销的那一次。 */
export const answered = shallowRef<Answer | null>(null);
/** 那一叠挂着时由它放退场和飞回来。 */
export const stage = shallowRef<{ away: (card: string, hide: () => unknown) => Promise<unknown>; back: (card: string, restore: () => unknown) => Promise<unknown> } | null>(null);
let timer = 0;

/** 不再等撤销：把那一条写掉。写不进去就把卡放回来。 */
export const settle = async () => {
  const last = answered.value;
  if (!last) return;
  window.clearTimeout(timer);
  answered.value = null;
  if (last.write && !(await release(last.write.kind))) { await last.restore(); return; }
  await last.after?.();
};
export const answer = async (next: Answer) => {
  await settle();
  if (next.write) hold(next.write);
  answered.value = next;
  timer = window.setTimeout(() => { void settle(); }, UNDO_MS);
  await (stage.value ? stage.value.away(next.card, next.hide) : next.hide());
};
export const undo = async () => {
  const last = answered.value;
  if (!last) return;
  window.clearTimeout(timer);
  if (last.revert) {
    try { await last.revert(); } catch { return; }
  }
  if (last.write) drop(last.write.kind);
  answered.value = null;
  await (stage.value ? stage.value.back(last.card, last.restore) : last.restore());
};
/** 离开概览、藏起窗口、关窗：等着的全部立刻写。 */
export const flushAnswers = async () => {
  await settle();
  await Promise.all([...waiting.keys()].map(release));
};

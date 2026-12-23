import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let fail = false;
vi.mock('../../lib/bridge', () => ({
  backend: {
    workoutFeedbackDismiss: async (id: string) => { if (fail) throw new Error('db'); calls.push(`dismiss:${id}`); },
    workoutFeedbackSnooze: async () => { calls.push('snooze'); },
    coachNoteDecide: async (id: number, accept: boolean) => { calls.push(`coach:${id}:${accept}`); },
  },
}));

const store = new Map<string, string>();
const fresh = async () => { vi.resetModules(); return import('../useAnswers'); };
const card = () => {
  const state = { shown: true };
  return { state, hide: () => { state.shown = false; }, restore: () => { state.shown = true; } };
};

describe('概览上的回应：五秒内能真的撤回，离开前一定写进去', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    fail = false;
    store.clear();
    vi.stubGlobal('window', { setTimeout, clearTimeout, localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('五秒内撤销：一次都没写，卡回来；不撤销就在五秒后写一次', async () => {
    const a = await fresh(), one = card();
    await a.answer({ card: 'feedback', write: { kind: 'feedback_dismiss', id: 'w1' }, ...one });
    expect(one.state.shown).toBe(false);
    await vi.advanceTimersByTimeAsync(4000);
    await a.undo();
    await vi.advanceTimersByTimeAsync(9000);
    expect(one.state.shown).toBe(true);
    expect(calls).toEqual([]);
    await a.answer({ card: 'feedback', write: { kind: 'feedback_dismiss', id: 'w1' }, ...one });
    await vi.advanceTimersByTimeAsync(5100);
    expect(calls).toEqual(['dismiss:w1']);
    expect(a.answered.value).toBeNull();
  });

  it('当场写进去的那种，撤销时真的去清', async () => {
    const a = await fresh(), one = card(), revert = vi.fn(async () => undefined);
    await a.answer({ card: 'deviation', revert, ...one });
    await a.undo();
    expect(revert).toHaveBeenCalledOnce();
    expect(one.state.shown).toBe(true);
  });

  it('接着回下一张、或者离开概览：前一条立刻写', async () => {
    const a = await fresh();
    await a.answer({ card: 'feedback', write: { kind: 'feedback_dismiss', id: 'w1' }, ...card() });
    await a.answer({ card: 'coach', write: { kind: 'coach_decide', id: 3, accept: true }, ...card() });
    expect(calls).toEqual(['dismiss:w1']);
    await a.flushAnswers();
    expect(calls).toEqual(['dismiss:w1', 'coach:3:true']);
    expect(store.get('zeppbridge-held-answers')).toBe('[]');
  });

  it('写不进去：卡放回来', async () => {
    const a = await fresh(), one = card();
    fail = true;
    await a.answer({ card: 'feedback', write: { kind: 'feedback_dismiss', id: 'w1' }, ...one });
    await a.settle();
    expect(one.state.shown).toBe(true);
  });

  it('没写完就被关掉：下次打开补写；过了那天的「今天别问」丢掉', async () => {
    store.set('zeppbridge-held-answers', JSON.stringify([{ kind: 'coach_decide', id: 7, accept: false }, { kind: 'feedback_snooze', day: '2020-01-01' }]));
    const a = await fresh();
    await Promise.all([a.replayHeld(), a.replayHeld()]);
    expect(calls).toEqual(['coach:7:false']);
    expect(store.get('zeppbridge-held-answers')).toBe('[]');
  });
});

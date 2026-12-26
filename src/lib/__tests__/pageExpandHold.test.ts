import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 卡 → 页展开：窗口必须先停在卡上，等首屏图表挂完、画面跟上了才起飞；有人要快进或打断时立刻起飞。 */
const h = vi.hoisted(() => ({
  drained: () => {},
  steady: () => {},
  steadyAsked: 0,
  held: 0,
  takenOff: 0,
}));

vi.mock('../motion/budget', () => ({
  holdMotion: () => () => {},
  stageMotion: () => () => {},
  whenSlotsDrained: () => new Promise<void>((resolve) => { h.drained = resolve; }),
}));
vi.mock('../motion/steady', () => ({
  whenFramesSteady: () => { h.steadyAsked += 1; return new Promise<void>((resolve) => { h.steady = resolve; }); },
}));
vi.mock('../motion/focusTarget', () => ({ findFocusTarget: () => null, focusScrollDelta: () => 0, revealFocusLater: () => {} }));
vi.mock('../motion/interrupt', () => ({ hurryAnimation: () => {}, onMotionEscape: () => () => {} }));
vi.mock('../motion/window', () => ({ bleedRect: (rect: unknown) => rect, ownTone: () => null }));
vi.mock('../../composables/pageMorph/links', () => ({
  bigEnough: () => true, main: () => ({ contains: () => true }), noop: () => {}, rectOf: () => ({ left: 0, top: 0, width: 1, height: 1 }),
}));
vi.mock('../motion/pageFlight', () => ({
  PAGE_WINDOW_EASE: 'linear', PAGE_WINDOW_MS: 600,
  backdropFor: () => ({}), contentIn: () => [], plateIn: () => [], replicaOut: () => [], fillOut: () => [], windowBack: () => [],
  pageVeil: () => null, settleTransitions: () => {}, veilIn: () => ({ frames: [], options: {} }),
  hide: () => null,
  fly: () => ({
    main: { finished: new Promise<void>(() => {}) },
    anims: [],
    hold: () => { h.held += 1; return () => { h.takenOff += 1; }; },
  }),
}));

const { startExpand } = await import('../../composables/pageMorph/expand');

const flush = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
const open = (previous: unknown = null) => {
  const state = { expandLeaving: null, expandPath: '/heart', live: null as null | { go?: () => void; hurry: () => void } };
  const ctx = { state, back: () => {}, ledger: { adopt: () => previous, dropIfDone: () => {}, disposePage: () => {}, takeHold: () => () => {} } };
  const el = { classList: { add: () => {} }, children: [], style: {} };
  const rect = { left: 0, top: 0, width: 10, height: 10 };
  const origin = { card: { isConnected: true }, rect, radius: 20, replica: null };
  (startExpand as (...args: unknown[]) => void)(ctx, el, () => {}, origin, rect, {}, null);
  return state;
};

describe('card to page expand', () => {
  beforeEach(() => { Object.assign(h, { steadyAsked: 0, held: 0, takenOff: 0 }); });

  it('holds on the card, then takes off once charts are in and frames are steady', async () => {
    open();
    expect(h.held).toBe(1);
    await flush();
    expect(h.steadyAsked).toBe(0);
    h.drained();
    await flush();
    expect(h.steadyAsked).toBe(1);
    expect(h.takenOff).toBe(0);
    h.steady();
    await flush();
    expect(h.takenOff).toBe(1);
  });

  it('takes off at once when hurried, and only once', async () => {
    const state = open();
    state.live!.hurry();
    expect(h.takenOff).toBe(1);
    h.drained();
    await flush();
    h.steady();
    await flush();
    expect(h.takenOff).toBe(1);
  });

  it('does not hold when it turns back from a collapse half way', () => {
    open({ kind: 'collapse', path: '/heart', page: {}, claimed: new Set(), elapsed: 300, veilNow: 0, pageDone: () => {}, snap: { window: {}, replica: 1, fill: 1, content: 0, plate: 0, page: 1 } });
    expect(h.held).toBe(0);
  });
});

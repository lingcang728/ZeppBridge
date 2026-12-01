import { describe, expect, it } from 'vitest';
import { CLOSE_VEIL, coversRect, SOURCE_IN, sourceInFor } from '../motion/dialogFlight';

/* 弹窗关回来处的时间轴（「开」那条时间轴上的进度，关是倒着放：数越小越靠近落地）。
   2026-11-17 履历页「黑块」：遮罩要在真卡亮起来之前散完，不能在落定的面板周围留一整片暗底。 */
describe('dialog close timeline', () => {
  const veilGone = Math.max(...CLOSE_VEIL.filter((frame) => Number(frame.opacity) < 0.01).map((frame) => Number(frame.offset ?? 0)));

  it('clears the veil before the real card starts to come back', () => {
    expect(veilGone).toBeGreaterThanOrEqual(SOURCE_IN[1]);
  });

  it('starts clearing the veil as soon as the close starts', () => {
    const fullUntil = Math.min(...CLOSE_VEIL.filter((frame) => Number(frame.opacity) >= 1 && frame.offset !== undefined).map((frame) => Number(frame.offset)));
    expect(fullUntil).toBeGreaterThan(0.95);
  });

  it('brings the real card back before the panel fades', () => {
    expect(SOURCE_IN[0]).toBeGreaterThan(0.12);
    expect(SOURCE_IN[0]).toBeLessThan(SOURCE_IN[1]);
  });
});

describe('when the real source lights up', () => {
  const panel = { left: 400, top: 100, width: 600, height: 600 };
  const outside = { left: 1200, top: 20, width: 36, height: 36 };

  it('waits for the shape to land when the source sits outside the panel (nothing covers it on the way)', () => {
    expect(coversRect(panel, outside)).toBe(false);
    expect(sourceInFor(false, false)[1]).toBeLessThanOrEqual(0.14);
  });

  it('comes back under the panel when the panel covers it all the way', () => {
    expect(coversRect(panel, { left: 500, top: 200, width: 200, height: 100 })).toBe(true);
    expect(sourceInFor(false, true)).toBe(SOURCE_IN);
  });

  it('cross-fades with the copy of the button when there is no panel behind it', () => {
    expect(sourceInFor(true, false)[1]).toBeLessThanOrEqual(0.12);
  });
});

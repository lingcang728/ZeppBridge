import { describe, expect, it } from 'vitest';
import { contentLeave, fillArrive, FOCUS_HANDOVER, MORPH_HANDOVER, PAGE_LAND_AT, replicaArrive, SMALL_HANDOVER } from '../pageFlight';

/** 线性时间轴上某一刻的透明度。 */
const opacityAt = (frames: Keyframe[], at: number): number => {
  const points = frames.map((frame, i) => ({ at: (frame.offset as number | undefined) ?? (i === 0 ? 0 : 1), value: Number(frame.opacity) }));
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    if (at <= b.at) return b.at === a.at ? b.value : a.value + (b.value - a.value) * ((at - a.at) / (b.at - a.at));
  }
  return points[points.length - 1].value;
};

describe('收回的换手：内容、垫层、拷贝先后交替', () => {
  for (const [name, hand] of Object.entries({ MORPH_HANDOVER, FOCUS_HANDOVER, SMALL_HANDOVER })) {
    it(`${name}：内容淡掉之前拷贝不出来，两份文字从不同时看得见`, () => {
      const content = contentLeave(hand);
      const replica = replicaArrive(hand);
      for (let i = 0; i <= 200; i += 1) {
        expect(Math.min(opacityAt(content, i / 200), opacityAt(replica, i / 200))).toBeLessThan(0.12);
      }
    });
    it(`${name}：拷贝亮起来之前垫层已经盖实，窗口里不露底`, () => {
      expect(opacityAt(fillArrive(hand), hand.replica[0])).toBeGreaterThan(0.99);
      const content = contentLeave(hand);
      const fill = fillArrive(hand);
      for (let i = 0; i <= 200; i += 1) {
        // 内容和垫层叠起来的覆盖率：任何一刻都不低于七成。
        const covered = 1 - (1 - opacityAt(content, i / 200)) * (1 - opacityAt(fill, i / 200));
        expect(covered).toBeGreaterThan(0.7);
      }
    });
    it(`${name}：落定之前换完`, () => {
      expect(hand.replica[1]).toBeLessThanOrEqual(PAGE_LAND_AT + 1e-9);
    });
  }
});

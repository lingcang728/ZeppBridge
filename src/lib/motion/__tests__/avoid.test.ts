import { describe, expect, it } from 'vitest';
import { avoidTarget, type AvoidOptions } from '../avoid';

/** 测试环境没有 DOMRect：avoidTarget 只读这几个字段。 */
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
const repel: Required<AvoidOptions> = { mode: 'repel', radius: 100, max: 10, lift: 2, selector: '[data-avoid]' };
const attract: Required<AvoidOptions> = { ...repel, mode: 'attract', radius: 40, max: 4, lift: 0 };
const card = rect(100, 100, 100, 100);

describe('鼠标避让的目标位移', () => {
  it('超出半径不动', () => {
    expect(avoidTarget(card, 400, 150, repel)).toEqual({ x: 0, y: 0 });
    expect(avoidTarget(card, 150, 400, attract)).toEqual({ x: 0, y: 0 });
  });

  it('repel：指针在右边，块往左让；越近让得越多，封顶 max', () => {
    const far = avoidTarget(card, 280, 150, repel);
    const near = avoidTarget(card, 210, 150, repel);
    expect(far.x).toBeLessThan(0);
    expect(near.x).toBeLessThan(far.x);
    expect(Math.hypot(near.x, near.y)).toBeLessThanOrEqual(repel.max);
  });

  it('repel：指针在块上，只被带一点并抬起 lift', () => {
    const on = avoidTarget(card, 150, 150, repel);
    expect(on).toEqual({ x: 0, y: -2 });
    const edge = avoidTarget(card, 200, 150, repel);
    expect(edge.x).toBeCloseTo(repel.max * 0.33);
  });

  it('attract：朝指针偏，不超过 max', () => {
    const right = avoidTarget(card, 210, 150, attract);
    expect(right.x).toBeGreaterThan(0);
    expect(right.x).toBeLessThanOrEqual(attract.max);
    const above = avoidTarget(card, 150, 90, attract);
    expect(above.y).toBeLessThan(0);
  });
});

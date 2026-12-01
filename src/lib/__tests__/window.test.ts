import { describe, expect, it } from 'vitest';
import { cardFrame } from '../deck/morph';
import { arcMidpoint, belowLine, bleedRect, cardPoses, contentPin, contentPlacement, replicaPlacement, steadyRadius, windowInset, windowPoses } from '../motion/window';

describe('windowInset', () => {
  const frame = { left: 0, top: 60, width: 1000, height: 700 };

  it('crops the window to the card it lands on', () => {
    const card = { left: 40, top: 120, width: 300, height: 180 };
    expect(windowInset(card, frame, 20)).toBe('inset(60px 660px 460px 40px round 20px)');
  });

  it('never goes negative when a card pokes outside the page', () => {
    expect(windowInset({ left: -10, top: 0, width: 200, height: 100 }, frame, 8)).toBe('inset(0px 810px 660px 0px round 8px)');
  });
});

describe('steady corner radius (clip-path stays on the compositor only if the radius never changes)', () => {
  const card = { left: 40, top: 120, width: 300, height: 180 };
  const page = { left: 0, top: 60, width: 1000, height: 700 };

  it('uses the card end radius for card <-> page, either way round', () => {
    expect(steadyRadius(card, 20, page, 0)).toBe(20);
    expect(steadyRadius(page, 0, card, 20)).toBe(20);
  });

  it('uses the smaller card radius for small card <-> big card', () => {
    expect(steadyRadius(card, 22, page, 34)).toBe(22);
    expect(steadyRadius(page, 34, card, 22)).toBe(22);
  });

  it('bleeds the page end out by one radius so the arcs leave the frame (square corners without animating the radius)', () => {
    expect(windowInset(bleedRect(page, 20), page, 20, true)).toBe('inset(-20px -20px -20px -20px round 20px)');
  });
});

describe('arcMidpoint', () => {
  const card = { left: 700, top: 500, width: 200, height: 100 };
  const page = { left: 0, top: 0, width: 1000, height: 700 };

  it('lets the vertical move lead the horizontal one, so the path bends', () => {
    const mid = arcMidpoint(card, page);
    // 水平刚好一半，竖直已经走了六成多
    expect(mid.left).toBe(350);
    expect(mid.width).toBe(600);
    expect(mid.top).toBeCloseTo(500 * (1 - 0.64));
    expect(mid.height).toBeCloseTo(100 + 600 * 0.64);
  });

  it('is symmetric in time: the same bend on the way back', () => {
    const mid = arcMidpoint(page, card);
    expect(mid.top).toBeCloseTo(500 * 0.64);
  });
});

describe('windowPoses (page, backing plate and card copy share one set of keyframes)', () => {
  const card = { left: 700, top: 500, width: 200, height: 100 };
  const view = { left: 0, top: 0, width: 1000, height: 700 };
  const page = { left: 0, top: 60, width: 1000, height: 2400 };
  const from = { rect: card, anchor: { x: card.left, y: card.top } };
  const to = { rect: bleedRect(view, 20), anchor: { x: page.left, y: page.top } };

  it('starts on the card and ends on the page, with the page top-left riding from the card corner home', () => {
    const poses = windowPoses(from, to);
    expect(poses[0]).toEqual(from);
    expect(poses[poses.length - 1]).toEqual(to);
    expect(poses[1].anchor.y - card.top).toBeCloseTo((page.top - card.top) * 0.64);
    expect(poses[1].anchor.x - card.left).toBeCloseTo((page.left - card.left) * 0.5);
  });

  it('crops the real page to exactly the same on-screen rectangle as the plate at every keyframe', () => {
    for (const pose of windowPoses(from, to)) {
      const frame = cardFrame(pose, page, 20);
      const [tx, ty] = String(frame.transform).match(/-?[\d.]+/g)!.map(Number);
      const [top, right, bottom, left] = String(frame.clipPath).match(/-?[\d.]+(?=px)/g)!.map(Number);
      const shown = { left: page.left + tx + left, top: page.top + ty + top };
      expect(shown.left).toBeCloseTo(pose.rect.left, 1);
      expect(shown.top).toBeCloseTo(pose.rect.top, 1);
      expect(page.left + tx + page.width - right).toBeCloseTo(pose.rect.left + pose.rect.width, 1);
      expect(page.top + ty + page.height - bottom).toBeCloseTo(pose.rect.top + pose.rect.height, 1);
    }
  });
});

describe('belowLine', () => {
  it('keeps a source that is fully below the bar', () => {
    const rect = { left: 10, top: 120, width: 200, height: 80 };
    expect(belowLine(rect, 84)).toBe(rect);
  });
  it('drops the part hidden under the bar', () => {
    expect(belowLine({ left: 10, top: 40, width: 200, height: 120 }, 84)).toEqual({ left: 10, top: 84, width: 200, height: 76 });
  });
  it('grows from a thin strip when the source is entirely under the bar', () => {
    expect(belowLine({ left: 10, top: -100, width: 200, height: 120 }, 84)).toEqual({ left: 10, top: 84, width: 200, height: 24 });
  });
});

describe('container morph: the whole page shrinks into the window, the card copy always fits it', () => {
  const card = { left: 700, top: 300, width: 320, height: 300 };
  const view = { left: 0, top: 0, width: 1400, height: 800 };
  // 页面滚下去 500、左右各有 100 的留白。
  const full = { rect: bleedRect(view, 20), anchor: { x: 100, y: -440 } };
  const collapse = cardPoses(full, { rect: card, anchor: { x: card.left, y: card.top - 500 } }, card);

  const shownContent = (pose: (typeof collapse)[number], x: number, y: number) => {
    const { x: tx, y: ty, k } = contentPlacement(pose, full);
    const pin = contentPin(full);
    return { x: pose.anchor.x + pin.x + tx + k * (x - pin.x), y: pose.anchor.y + pin.y + ty + k * (y - pin.y) };
  };

  it('pins the visible screen of the page to the window: both side edges stay on the window edges', () => {
    const pin = contentPin(full);
    for (const pose of collapse) {
      const leftTop = shownContent(pose, pin.x, pin.y);
      const rightTop = shownContent(pose, pin.x + full.rect.width, pin.y);
      expect(leftTop.x).toBeCloseTo(pose.rect.left, 5);
      expect(leftTop.y).toBeCloseTo(pose.rect.top, 5);
      expect(rightTop.x).toBeCloseTo(pose.rect.left + pose.rect.width, 5);
    }
  });

  it('is the untouched page at the full end', () => {
    expect(contentPlacement(full, full)).toEqual({ x: 0, y: 0, k: 1 });
  });

  it('only depends on the window rectangle, so a turn half-way picks up where it was', () => {
    const pose = collapse[1];
    const moved = { rect: pose.rect, anchor: { x: pose.anchor.x + 37, y: pose.anchor.y - 81 } };
    const at = (p: typeof pose) => ({ x: p.anchor.x + contentPlacement(p, full).x, y: p.anchor.y + contentPlacement(p, full).y });
    expect(at(moved).x).toBeCloseTo(at(pose).x, 5);
    expect(at(moved).y).toBeCloseTo(at(pose).y, 5);
  });

  it('never lets the card copy stick out of the window, at any time between keyframes', () => {
    for (let i = 1; i < collapse.length; i += 1) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const mix = (a: number, b: number) => a + (b - a) * t;
        const a = replicaPlacement(collapse[i - 1], card), b = replicaPlacement(collapse[i], card);
        const ra = collapse[i - 1].rect, rb = collapse[i].rect;
        const k = mix(a.k, b.k);
        expect(card.width * k).toBeLessThanOrEqual(mix(ra.width, rb.width) + 0.01);
        expect(card.height * k).toBeLessThanOrEqual(mix(ra.height, rb.height) + 0.01);
      }
    }
  });

  it('is never flatter than the card on the way, so no bands open beside the copy', () => {
    for (const pose of collapse.slice(1)) {
      expect(pose.rect.width / pose.rect.height).toBeLessThanOrEqual(card.width / card.height + 0.001);
      expect(replicaPlacement(pose, card).x).toBeCloseTo(pose.rect.left - pose.anchor.x, 5);
    }
  });

  it('leaves both ends and windows taller than the card alone', () => {
    const row = { width: 900, height: 90 };
    const end = { rect: { left: 50, top: 400, width: 900, height: 90 }, anchor: { x: 50, y: 400 } };
    expect(cardPoses(full, end, row)).toEqual(windowPoses(full, end));
    expect(collapse[0]).toEqual(full);
  });

  it('lands the copy exactly on the card', () => {
    const last = collapse[collapse.length - 1];
    const { x, y, k } = replicaPlacement(last, card);
    expect(k).toBe(1);
    expect(last.anchor.x + x).toBeCloseTo(card.left, 5);
    expect(last.anchor.y + y).toBeCloseTo(card.top, 5);
  });

  it('keeps a small source at its own size', () => {
    expect(replicaPlacement(collapse[1], { width: 36, height: 36 }, false).k).toBe(1);
  });
});

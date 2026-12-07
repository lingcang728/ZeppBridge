/**
 * 鼠标避让 / 磁吸（`v-avoid`）：指针靠近时，一组元素轻轻让开（repel）或被吸过去一点（attract），移开后弹回。
 *
 * - 挂在容器上，容器里带 `[data-avoid]` 的子元素参与；一组共用一个 pointermove，rAF 里每帧最多算一次。
 * - 各元素的位置在指针进容器时量一次，滚动、缩放、动画放完时作废重量；不在每帧里量。
 * - 位移写到元素的独立 `translate` 上（不占 transform：卡片的悬停抬起、高光照旧），走一根小弹簧积分，
 *   停稳后不再跑帧。
 * - repel：指针在某块上时，那块微微被指针带一下，旁边的块按离指针的距离让开；attract：靠近的块朝指针偏一点。
 * - 减少动效 / 低特效、滚动中、卡 ↔ 页形变途中都归零不动；触屏不启用。
 * - 起作用期间容器带 `data-avoiding`：元素自己 CSS 里对 translate 的过渡 / 悬停位移要在这时让开（否则逐帧写的位移会被过渡拖慢）。
 */
import type { Directive, DirectiveBinding } from 'vue';
import { lessMotion } from './lessMotion';

export interface AvoidOptions {
  mode?: 'repel' | 'attract';
  /** 影响半径（像素，从元素边缘算）。 */
  radius?: number;
  /** 最多偏多少像素。 */
  max?: number;
  /** repel 时指针所在那块额外往上抬多少像素（代替它自己 CSS 里的悬停抬起）。 */
  lift?: number;
  /** 哪些子元素参与（默认带 `data-avoid` 的）。 */
  selector?: string;
}

interface Body { el: HTMLElement; rect: DOMRect | null; x: number; y: number; vx: number; vy: number }
type AvoidHost = HTMLElement & { __avoid?: { off: () => void; set: (o: AvoidOptions) => void } };

const STIFFNESS = 220;
const DAMPING = 20;

const quiet = (): boolean => lessMotion() || document.documentElement.hasAttribute('data-scrolling') || document.documentElement.hasAttribute('data-motion');

/** 指针到矩形边缘的距离（在里面为 0），以及从指针指向矩形中心的单位向量。 */
const away = (rect: DOMRect, px: number, py: number) => {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = Math.max(rect.left - px, 0, px - rect.right);
  const dy = Math.max(rect.top - py, 0, py - rect.bottom);
  const vx = cx - px;
  const vy = cy - py;
  const len = Math.hypot(vx, vy) || 1;
  return { edge: Math.hypot(dx, dy), ux: vx / len, uy: vy / len, inside: dx === 0 && dy === 0, cx, cy };
};

/** 目标位移：纯函数，便于测试。 */
export const avoidTarget = (rect: DOMRect, px: number, py: number, o: Required<AvoidOptions>): { x: number; y: number } => {
  const a = away(rect, px, py);
  if (o.mode === 'attract') {
    if (a.edge > o.radius) return { x: 0, y: 0 };
    const reach = 1 - a.edge / o.radius;
    // 朝指针偏：离中心越远偏得越多，封顶 max。
    const nx = Math.max(-1, Math.min(1, (px - a.cx) / (rect.width / 2 || 1)));
    const ny = Math.max(-1, Math.min(1, (py - a.cy) / (rect.height / 2 || 1)));
    return { x: nx * o.max * reach, y: ny * o.max * reach };
  }
  if (a.inside) {
    // 指针在这块上：跟着指针轻轻偏一点（三分之一），像被托起。
    const nx = (px - a.cx) / (rect.width / 2 || 1);
    const ny = (py - a.cy) / (rect.height / 2 || 1);
    return { x: nx * o.max * 0.33, y: ny * o.max * 0.33 - o.lift };
  }
  if (a.edge > o.radius) return { x: 0, y: 0 };
  const push = (1 - a.edge / o.radius) ** 2 * o.max;
  return { x: a.ux * push, y: a.uy * push };
};

const DEFAULTS: Required<AvoidOptions> = { mode: 'repel', radius: 120, max: 8, lift: 0, selector: '[data-avoid]' };

const attach = (host: AvoidHost, initial: AvoidOptions) => {
  let opts: Required<AvoidOptions> = { ...DEFAULTS, ...initial };
  let bodies: Body[] = [];
  let px = 0;
  let py = 0;
  let inside = false;
  let frame = 0;
  let last = 0;

  const collect = () => {
    const els = [...host.querySelectorAll<HTMLElement>(opts.selector)];
    const old = new Map(bodies.map((b) => [b.el, b]));
    bodies = els.map((el) => old.get(el) ?? { el, rect: null, x: 0, y: 0, vx: 0, vy: 0 });
  };
  const forget = () => { for (const b of bodies) b.rect = null; };
  const measure = (b: Body): DOMRect => {
    if (!b.rect) {
      const r = b.el.getBoundingClientRect();
      // 量的是带着当前位移的框，减掉位移才是它的原位。
      b.rect = new DOMRect(r.left - b.x, r.top - b.y, r.width, r.height);
    }
    return b.rect;
  };

  const step = (now: number) => {
    frame = 0;
    const dt = Math.min(0.032, last ? (now - last) / 1000 : 0.016);
    last = now;
    const still = !inside || quiet();
    let moving = false;
    for (const b of bodies) {
      if (!b.el.isConnected) continue;
      const target = still ? { x: 0, y: 0 } : avoidTarget(measure(b), px, py, opts);
      const ax = STIFFNESS * (target.x - b.x) - DAMPING * b.vx;
      const ay = STIFFNESS * (target.y - b.y) - DAMPING * b.vy;
      b.vx += ax * dt;
      b.vy += ay * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const settled = Math.abs(target.x - b.x) < 0.05 && Math.abs(target.y - b.y) < 0.05 && Math.abs(b.vx) < 0.5 && Math.abs(b.vy) < 0.5;
      if (settled) {
        b.x = target.x; b.y = target.y; b.vx = 0; b.vy = 0;
      } else {
        moving = true;
      }
      b.el.style.translate = Math.abs(b.x) < 0.05 && Math.abs(b.y) < 0.05 ? '' : `${b.x.toFixed(2)}px ${b.y.toFixed(2)}px`;
    }
    host.toggleAttribute('data-avoiding', !still || moving);
    if (moving || (inside && !quiet())) frame = requestAnimationFrame(step);
    else last = 0;
  };
  const kick = () => { if (!frame) frame = requestAnimationFrame(step); };

  const move = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    px = event.clientX;
    py = event.clientY;
    if (!inside) {
      inside = true;
      collect();
      forget();
      window.addEventListener('scroll', forget, { capture: true, passive: true });
      window.addEventListener('resize', forget, { passive: true });
    }
    kick();
  };
  const leave = () => {
    inside = false;
    window.removeEventListener('scroll', forget, { capture: true });
    window.removeEventListener('resize', forget);
    kick();
  };
  const press = () => {
    // 按下去就归位：点开卡片时形变从卡的原位起飞。
    for (const b of bodies) { b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.el.style.translate = ''; }
    inside = false;
  };
  const settledAnim = (event: Event) => { if (bodies.some((b) => b.el === event.target)) forget(); };

  host.addEventListener('pointermove', move, { passive: true });
  host.addEventListener('pointerleave', leave);
  host.addEventListener('pointerdown', press);
  host.addEventListener('animationend', settledAnim);
  host.__avoid = {
    set: (o) => { opts = { ...DEFAULTS, ...o }; },
    off: () => {
      cancelAnimationFrame(frame);
      leave();
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('pointerdown', press);
      host.removeEventListener('animationend', settledAnim);
      for (const b of bodies) b.el.style.translate = '';
      host.removeAttribute('data-avoiding');
    },
  };
};

export const vAvoid: Directive<AvoidHost, AvoidOptions | undefined> = {
  mounted(el, binding: DirectiveBinding<AvoidOptions | undefined>) {
    if (!window.matchMedia?.('(hover: hover)').matches) return;
    attach(el, binding.value ?? {});
  },
  updated(el, binding) { el.__avoid?.set(binding.value ?? {}); },
  unmounted(el) {
    el.__avoid?.off();
    delete el.__avoid;
  },
};

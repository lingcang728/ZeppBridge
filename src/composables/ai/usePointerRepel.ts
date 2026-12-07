/**
 * 舞台上的牌躲指针：鼠标在撒牌区里移动时，离指针近的牌轻轻让开，移开后弹回（lib/motion/avoid.ts 的 avoidTarget，repel）。
 *
 * 位移不直接写到元素上，而是并进舞台的 `placed`（牌的位置、线的端点都读它），所以线跟着牌一起让。
 * 牌位用舞台坐标算（牌位 + 拖过的偏移），舞台的屏幕位置只在指针进来时量一次，滚动 / 缩放时作废重量；不在每帧里量 DOM。
 * 只在还没停稳时跑 rAF，停稳后指针不动就不再算。拖牌、交出、页面看不见、减少动效 / 低特效、滚动中、形变途中都归零。
 */
import { onBeforeUnmount, shallowRef, type Ref } from 'vue';
import { avoidTarget } from '../../lib/motion/avoid';
import { lessMotion } from '../../lib/motion/lessMotion';

export interface RepelBox { id: string; x: number; y: number; width: number; height: number }

interface Body { x: number; y: number; vx: number; vy: number }

const STIFFNESS = 220;
const DAMPING = 20;
const NONE = Object.freeze({ x: 0, y: 0 });

export const usePointerRepel = (options: {
  stage: Ref<HTMLElement | null>;
  boxes: () => RepelBox[];
  paused: () => boolean;
  radius?: number;
  max?: number;
}) => {
  const avoid = { mode: 'repel', radius: options.radius ?? 140, max: options.max ?? 18, lift: 0, selector: '' } as const;
  const shifts = shallowRef<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  const bodies = new Map<string, Body>();
  let origin: DOMRect | null = null;
  let px = 0;
  let py = 0;
  let inside = false;
  let frame = 0;
  let last = 0;

  const quiet = () => {
    const root = document.documentElement;
    return lessMotion() || options.paused() || root.hasAttribute('data-scrolling') || root.hasAttribute('data-motion');
  };
  const step = (now: number) => {
    frame = 0;
    const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    const still = !inside || quiet();
    let moving = false;
    let changed = false;
    const next = new Map<string, { x: number; y: number }>();
    const seen = new Set<string>();
    for (const box of options.boxes()) {
      seen.add(box.id);
      let body = bodies.get(box.id);
      if (!body) bodies.set(box.id, body = { x: 0, y: 0, vx: 0, vy: 0 });
      const target = still ? NONE : avoidTarget(new DOMRect(box.x, box.y, box.width, box.height), px, py, avoid);
      const x0 = body.x;
      const y0 = body.y;
      body.vx += (STIFFNESS * (target.x - body.x) - DAMPING * body.vx) * dt;
      body.vy += (STIFFNESS * (target.y - body.y) - DAMPING * body.vy) * dt;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      if (Math.abs(target.x - body.x) < 0.05 && Math.abs(target.y - body.y) < 0.05 && Math.abs(body.vx) < 0.5 && Math.abs(body.vy) < 0.5) {
        body.x = target.x; body.y = target.y; body.vx = 0; body.vy = 0;
      } else {
        moving = true;
      }
      if (body.x !== x0 || body.y !== y0) changed = true;
      if (Math.abs(body.x) >= 0.05 || Math.abs(body.y) >= 0.05) next.set(box.id, { x: body.x, y: body.y });
    }
    for (const id of [...bodies.keys()]) if (!seen.has(id)) { bodies.delete(id); changed = true; }
    if (changed) shifts.value = next;
    if (moving) frame = requestAnimationFrame(step);
    else last = 0;
  };
  const kick = () => { if (!frame) frame = requestAnimationFrame(step); };
  const forget = () => { origin = null; };

  const move = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    const stage = options.stage.value;
    if (!stage) return;
    if (!inside) {
      inside = true;
      window.addEventListener('scroll', forget, { capture: true, passive: true });
      window.addEventListener('resize', forget, { passive: true });
    }
    origin ??= stage.getBoundingClientRect();
    px = event.clientX - origin.left;
    py = event.clientY - origin.top;
    kick();
  };
  const leave = () => {
    inside = false;
    window.removeEventListener('scroll', forget, { capture: true });
    window.removeEventListener('resize', forget);
    kick();
  };

  let bound: HTMLElement | null = null;
  const bind = (el: HTMLElement | null) => {
    if (bound === el) return;
    bound?.removeEventListener('pointermove', move);
    bound?.removeEventListener('pointerleave', leave);
    bound = el;
    if (!el || !window.matchMedia?.('(hover: hover)').matches) return;
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerleave', leave);
  };
  onBeforeUnmount(() => { cancelAnimationFrame(frame); bind(null); leave(); });

  const shiftOf = (id: string) => shifts.value.get(id) ?? NONE;
  return { shiftOf, bind, kick };
};

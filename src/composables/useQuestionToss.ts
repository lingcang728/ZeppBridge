/**
 * 「今日一问」换一问：把眼前这张卡往哪个方向都能拖走，下一问早就垫在下面，中间不空。手感和设置页的卡、概览的那一叠一样。
 *
 * 拖起来的那一刻给眼前这张拍一份拷贝盖在上面跟手走，真正的卡马上换成下一问、略小一点垫在底下，拖得越开升得越满；
 * 甩走就定下来，没甩开就弹回原处、换回原来那一问。只动 transform 和 opacity。
 */
import { nextTick, onBeforeUnmount, type Ref } from 'vue';
import { tween } from './useTween';
import { growInPlace } from '../lib/motion/reflow';
import { lessMotion } from '../lib/motion/lessMotion';
import { paced } from '../lib/motion/timing';

type Vec = { x: number; y: number };
const NONE: Vec = { x: 0, y: 0 };
const START = 6;
/** 垫在下面的那张起初小多少。 */
const SUNK = 0.04;

export interface QuestionTossOptions {
  root: Ref<HTMLElement | null>;
  /** 这会儿能不能换（只有一问、正摊着牌、正缩成胶囊时不能）。 */
  ready: () => boolean;
  /** 垫在下面的换成下一问（1）、上一问（-1），或换回原来那一问（0）。 */
  peek: (by: 1 | -1 | 0) => void;
  /** 垫着的这一问定下来。 */
  commit: () => void;
}

export const useQuestionToss = ({ root, ready, peek, commit }: QuestionTossOptions) => {
  let copy: HTMLElement | null = null;
  let held = NONE;
  let side: 1 | -1 | 0 = 0;
  let stop = () => {};
  /** 正往外飞：落定时换成垫着的这一问；否则落定就是弹回来了。 */
  let leaving = false;

  const size = () => ({ w: root.value?.offsetWidth ?? 600, h: root.value?.offsetHeight ?? 150 });
  /** 往左、往上是下一问，往右、往下是上一问。 */
  const sideOf = ({ x, y }: Vec): 1 | -1 => ((Math.abs(x) >= Math.abs(y) ? x : y) < 0 ? 1 : -1);
  const along = ({ x, y }: Vec, wide: number, tall: number) => { const all = Math.hypot(x, y) || 1; return Math.abs(x) / all * wide + Math.abs(y) / all * tall; };
  const reach = (to: Vec) => { const { w, h } = size(); return along(to, Math.min(320, w * 0.5), Math.min(200, h)); };
  const far = (to: Vec) => { const { w, h } = size(); return along(to, w, h * 1.7); };

  const pose = () => {
    const el = root.value;
    if (!el || !copy) return;
    const pulled = Math.hypot(held.x, held.y);
    copy.style.transform = `translate(${held.x}px, ${held.y}px) rotate(${Math.max(-5, Math.min(5, held.x * 0.014))}deg)`;
    copy.style.opacity = String(pulled ? Math.min(1, Math.max(0, (1 - pulled / far(held)) / 0.4)) : 1);
    el.style.transform = `scale(${1 - SUNK * (1 - Math.min(1, pulled ? pulled / reach(held) : 0))})`;
  };
  const cover = () => {
    const el = root.value!;
    const next = el.cloneNode(true) as HTMLElement;
    next.inert = true;
    next.setAttribute('aria-hidden', 'true');
    next.classList.add('is-tossed');
    next.removeAttribute('data-row');
    next.removeAttribute('data-elastic');
    Object.assign(next.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` });
    el.parentElement!.append(next);
    return next;
  };
  const lift = () => {
    const el = root.value!;
    copy = cover();
    held = NONE;
    side = 0;
    leaving = false;
    // 几问的标题长短不一：换的途中先按住卡高，落定再过渡，下面的行不跳。
    el.style.height = `${el.offsetHeight}px`;
    el.classList.add('is-under');
  };
  const pull = (to: Vec) => {
    const next = sideOf(to);
    if ((to.x || to.y) && next !== side) { side = next; peek(next); }
    held = to;
    pose();
  };
  const land = () => {
    stop();
    if (!copy) return;
    const el = root.value;
    if (leaving) commit(); else peek(0);
    copy.remove();
    copy = null;
    leaving = false;
    if (!el) return;
    el.classList.remove('is-under');
    el.style.transform = '';
    void growInPlace(el, async () => { el.style.height = ''; await nextTick(); });
  };
  const glide = (to: Vec, ms: number) => {
    stop();
    let over = false;
    stop = tween([held.x, held.y], [to.x, to.y], ms, ([x, y]) => {
      held = { x: x!, y: y! };
      pose();
      if (x === to.x && y === to.y && !over) { over = true; land(); }
    });
  };
  const throwOff = (toward: Vec, speed = 0) => {
    const all = Math.hypot(toward.x, toward.y) || 1, way = far(toward), to = { x: toward.x / all * way, y: toward.y / all * way };
    const next = sideOf(toward);
    if (next !== side) { side = next; peek(next); }
    leaving = true;
    // 起步的速度接上松手时的速度（tween 的起步速度是 4 × 路程 ÷ 时长）。
    glide(to, Math.min(paced(420), Math.max(260, speed ? 4 * Math.hypot(to.x - held.x, to.y - held.y) / speed : paced(420))));
  };
  const release = (speed: Vec) => {
    const aim = { x: held.x + speed.x * 160, y: held.y + speed.y * 160 };
    if (Math.hypot(aim.x, aim.y) > reach(aim) * 0.42 && aim.x * held.x + aim.y * held.y > 0) throwOff(aim, Math.hypot(speed.x, speed.y));
    else glide(NONE, paced(320));
  };

  /** 点刷新键：往左甩走，露出下一问。 */
  const next = () => {
    land();
    if (!root.value || !ready()) return;
    if (lessMotion()) { peek(1); commit(); return; }
    lift();
    throwOff({ x: -1, y: 0 });
  };
  /** 不是手换的（数据刷新、昨晚刚记好）：旧的那份盖在上面淡掉。在画面更新之前调。 */
  const dissolve = () => {
    if (copy || !root.value || lessMotion()) return;
    const old = cover();
    void old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: paced(240), easing: 'ease' }).finished.catch(() => undefined).then(() => old.remove());
  };

  /* ---------- 拖 ---------- */
  let from: { x: number; y: number; id: number } | null = null;
  let dragging = false;
  let dragged = false;
  let trail: { x: number; y: number; t: number }[] = [];
  const down = (event: PointerEvent) => {
    dragged = false;
    if (event.button || !ready() || (event.target as Element).closest('.ask-tools')) return;
    from = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const move = (event: PointerEvent) => {
    if (!from || event.pointerId !== from.id) return;
    if (!dragging) {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < START) return;
      if (!ready()) { from = null; return; }
      // 还在弹回来的路上就接住它；正往外飞的先落定，再拖新的这张。
      if (copy && !leaving) stop(); else { land(); lift(); }
      dragging = dragged = true;
      from.x = event.clientX - held.x;
      from.y = event.clientY - held.y;
      trail = [];
      root.value?.setPointerCapture(event.pointerId);
    }
    trail = [...trail.filter((point) => event.timeStamp - point.t < 90), { x: event.clientX, y: event.clientY, t: event.timeStamp }];
    pull({ x: event.clientX - from.x, y: event.clientY - from.y });
  };
  const up = (event: PointerEvent) => {
    from = null;
    if (!dragging) return;
    dragging = false;
    const first = trail[0], still = !first || event.timeStamp - trail[trail.length - 1]!.t > 70;
    const ms = first ? Math.max(1, event.timeStamp - first.t) : 1;
    release(still ? NONE : { x: (event.clientX - first.x) / ms, y: (event.clientY - first.y) / ms });
  };
  /** 拖完松手浏览器会补一次点击，别把卡点开。 */
  const swallow = (event: MouseEvent) => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } };

  onBeforeUnmount(() => { stop(); copy?.remove(); });
  return { next, land, dissolve, busy: () => !!copy, on: { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, dragstart: (event: Event) => event.preventDefault() }, swallow };
};

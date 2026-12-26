/**
 * 运动列表日 / 周 / 月换档的动效：每次运动的小图（实物图、轨迹）从旧位置走到新位置，
 * 走到一小半时新排版的字淡进来，柱子和色条长出来。新排版当场就在，不垫幽灵板。
 * 放到一半再换一档，从此刻的位置接着走。逐帧只动 transform / opacity。
 *
 * 模板里的约定：
 * - `.album-card` 一张卡；`.album-row` 日里的一行；
 * - `data-fly="a:<id>"` 实物图、`data-fly="r:<id>"` 轨迹；
 * - `data-late` 晚一点淡进来的字；`data-plate` 底板画在 ::before 上，跟着淡进来；`data-grow="x | y"` 长出来的条和柱子。
 */
import { lessMotion } from '../motion/lessMotion';
import { headLine, scroller, viewportBox } from './albumMotion';

const FLY_MS = 650;
const LATE_MS = 200;
const FADE_MS = 380;
const GROW_MS = 620;
const MOVE = 'cubic-bezier(.4,.6,.2,1)';
const GROW = 'cubic-bezier(.22,1,.36,1)';

let runs: Animation[] = [];
/** 飞的时候放开裁切的卡（content-visibility 会把飞出卡外的小图裁掉）。 */
let opened: HTMLElement[] = [];
const release = () => { opened.forEach((card) => card.style.removeProperty('content-visibility')); opened = []; };

const cardsIn = (body: HTMLElement): HTMLElement[] => {
  const view = viewportBox();
  return [...body.querySelectorAll<HTMLElement>('.album-card')].filter((card) => {
    const box = card.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.top + view.height;
  });
};
const open = (cards: (HTMLElement | undefined)[]) => cards.forEach((card) => {
  if (!card || opened.includes(card)) return;
  card.style.setProperty('content-visibility', 'visible');
  opened.push(card);
});

interface Seen { x: number; y: number; h: number; kind: string }
const splitMark = (el: HTMLElement) => ({ kind: el.dataset.fly!.slice(0, 1), id: el.dataset.fly!.slice(2) });

/** 屏幕上看得见的小图。同一次运动既有图又有轨迹时按轨迹记。 */
const seenIn = (body: HTMLElement): Map<string, Seen> => {
  const view = viewportBox();
  const out = new Map<string, Seen>();
  for (const card of cardsIn(body)) {
    card.querySelectorAll<HTMLElement>('[data-fly]').forEach((el) => {
      const box = el.getBoundingClientRect();
      if (!box.width || box.bottom < view.top || box.top > view.top + view.height) return;
      const { kind, id } = splitMark(el);
      if (kind === 'r' || !out.has(id)) out.set(id, { x: box.left + box.width / 2, y: box.top + box.height / 2, h: box.height, kind });
    });
  }
  return out;
};

export async function flySwap(options: {
  body: HTMLElement;
  /** 换排版（Vue 渲染完再返回）；`pin`：换完要停在哪一次运动上。 */
  swap: (pin?: string) => Promise<void>;
  next: () => HTMLElement | null;
  /** 点了某一次运动：换完停在它那一行。不给就钉住屏幕最上面那一次。 */
  pick?: string;
}): Promise<void> {
  const main = scroller();
  const calm = lessMotion();
  const old = seenIn(options.body);
  let pin = options.pick;
  if (!pin && (main?.scrollTop ?? 0) > 40) {
    const line = headLine() + 30;
    let best = Infinity;
    old.forEach((mark, id) => { if (mark.y > line && mark.y < best) { best = mark.y; pin = id; } });
  }
  runs.forEach((run) => run.cancel());
  runs = [];
  release();
  await options.swap(pin);
  const next = options.next();
  if (!next || !main) return;

  const mark = pin ? next.querySelector<HTMLElement>(`[data-fly="a:${CSS.escape(pin)}"], [data-fly="r:${CSS.escape(pin)}"]`) : null;
  const target = mark?.closest<HTMLElement>('.album-row, .album-card');
  if (target) {
    // 没画过的卡按估计高度占位：先放开它和前后几张按真高度排，再滚过去。
    const cards = [...next.querySelectorAll<HTMLElement>('.album-card')];
    const at = cards.indexOf(target.closest<HTMLElement>('.album-card')!);
    open(cards.slice(Math.max(0, at - 2), at + 4));
    main.scrollTop += target.getBoundingClientRect().top - headLine() - (options.pick ? 110 : 16);
  } else if (!pin) {
    main.scrollTop = 0;
  }
  if (calm) { release(); return; }
  const cards = cardsIn(next);
  open(cards);
  if (target) main.scrollTop += target.getBoundingClientRect().top - headLine() - (options.pick ? 110 : 16);

  // 先量完再一起起飞，不一边量一边改。
  const view = viewportBox();
  const plan: { el: Element; frames: Keyframe[]; timing: KeyframeAnimationOptions }[] = [];
  const fade = (el: Element, pseudoElement?: string) => plan.push({ el, frames: [{ opacity: 0 }, { opacity: 1 }], timing: { duration: FADE_MS, delay: LATE_MS, easing: MOVE, pseudoElement } });
  for (const card of cards) {
    card.querySelectorAll<HTMLElement>('[data-fly]').forEach((el) => {
      const box = el.getBoundingClientRect();
      const { kind, id } = splitMark(el);
      const from = old.get(id);
      if (!box.width || box.bottom < view.top - 40 || box.top > view.top + view.height + 40) return;
      if (!from) { fade(el); return; }
      const dx = from.x - box.left - box.width / 2;
      const dy = from.y - box.top - box.height / 2;
      plan.push({
        el, timing: { duration: FLY_MS, easing: MOVE },
        frames: [
          { transform: `translate(${dx}px, ${dy}px) scale(${from.h / box.height})`, opacity: from.kind === kind ? 1 : 0, offset: 0 },
          { opacity: 1, offset: 0.4 },
          { transform: 'none', opacity: 1, offset: 1 },
        ],
      });
    });
    // 屏幕外的字不用淡：一张月历上百个数字，全给动画，起飞那一下要多停一会儿。
    const onScreen = (el: Element) => { const box = el.getBoundingClientRect(); return box.bottom > view.top && box.top < view.top + view.height; };
    card.querySelectorAll('[data-late]').forEach((el) => { if (onScreen(el)) fade(el); });
    card.querySelectorAll('[data-plate]').forEach((el) => { if (onScreen(el)) fade(el, '::before'); });
    card.querySelectorAll<HTMLElement>('[data-grow]').forEach((el, i) => {
      const up = el.dataset.grow === 'y';
      plan.push({ el, frames: [{ transform: up ? 'scaleY(0)' : 'scaleX(0)' }, { transform: 'none' }], timing: { duration: GROW_MS, delay: LATE_MS + (up ? (i % 7) * 22 : 0), easing: GROW } });
    });
  }
  const mine = plan.map(({ el, frames, timing }) => el.animate(frames, { fill: 'backwards', ...timing }));
  runs = mine;
  void Promise.allSettled(mine.map((run) => run.finished)).then(() => { if (runs === mine) { runs = []; release(); } });
}

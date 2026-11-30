/**
 * 力量卡「同一动作合并一行，点开看每一组」的展开 / 收起。只动 transform / opacity，不动高度：
 *
 * - 排版一步到位（展开先占位，收起先让出），各动作的 tbody 从原来的位置滑到新位置（FLIP）；
 * - 明细面板外层带裁切往上缩、内层反向抵消，内容原地不动，露出多少由外层的下边决定。外层和下面各行同一条曲线、
 *   同一段时长，裁切边始终贴着下一行的上沿，两边的字不会压在一起；
 * - 半路再点：从此刻的画面位置折返，不跳回端点。
 */
import { nextTick, onBeforeUnmount, shallowRef, type Ref } from 'vue';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { OPEN_EASE } from '../../../lib/motion/timing';

export const FOLD_MS = 500;
const FADE_MS = 180;

export const useSetFold = (root: Ref<HTMLElement | null>) => {
  /** 点开的动作。 */
  const open = shallowRef<ReadonlySet<string>>(new Set());
  /** 面板还在画面上的动作：点开的，加上正在收起的。 */
  const shown = shallowRef<ReadonlySet<string>>(new Set());
  /** 正在动：卡片这时不裁切，收起途中还在新下边以外的行照样看得见。 */
  const folding = shallowRef(false);
  let running: Animation[] = [];
  let turn = 0;

  const bodies = () => [...(root.value?.querySelectorAll<HTMLElement>('tbody[data-ex]') ?? [])];
  const panelOf = (body: HTMLElement) => body.querySelector<HTMLElement>('.ex-panel');
  /** 面板此刻露出多少（0–1）。不在画面上的是 0。 */
  const shownRatio = (panel: HTMLElement | null): number => {
    if (!panel || !panel.offsetHeight) return 0;
    const shift = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42;
    return Math.min(1, Math.max(0, 1 + shift / panel.offsetHeight));
  };

  const set = (next: ReadonlySet<string>) => {
    open.value = next;
    shown.value = next;
  };

  /** 少动的版本：排版直接到位，面板只淡入 / 淡出。 */
  const fade = async (key: string, next: ReadonlySet<string>, mine: number) => {
    const panel = () => {
      const body = bodies().find((item) => item.dataset.ex === key);
      return body ? panelOf(body) : null;
    };
    const from = Number(panel() ? getComputedStyle(panel()!).opacity : 0);
    const opening = next.has(key);
    for (const animation of running) animation.cancel();
    running = [];
    folding.value = false;
    open.value = next;
    // 淡出时面板还占着位置，放完再拿掉。
    if (opening) { shown.value = new Set([...shown.value, ...next]); await nextTick(); }
    const animation = mine === turn
      ? panel()?.animate([{ opacity: from }, { opacity: opening ? 1 : 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'both' })
      : undefined;
    if (animation) {
      running = [animation];
      await animation.finished.catch(() => undefined);
    }
    if (mine !== turn) return;
    shown.value = open.value;
    await nextTick();
    if (mine !== turn) return;
    animation?.cancel();
    running = [];
  };

  const toggle = async (key: string) => {
    const next = new Set(open.value);
    if (!next.delete(key)) next.add(key);
    if (!root.value) { set(next); return; }
    const mine = ++turn;
    if (lessMotion()) return fade(key, next, mine);

    const before = new Map(bodies().map((body) => [body.dataset.ex!, {
      top: body.getBoundingClientRect().top,
      ratio: shownRatio(panelOf(body)),
    }]));
    open.value = next;
    shown.value = new Set([...shown.value, ...next]);
    folding.value = true;
    await nextTick();
    // 等待的这一拍里又点了一次：后一次接手（它量到的就是这一次之前的画面）。
    if (mine !== turn) return;
    for (const animation of running) animation.cancel();
    running = [];

    const timing: KeyframeAnimationOptions = { duration: FOLD_MS, easing: OPEN_EASE, fill: 'both' };
    const play = (el: HTMLElement, from: Keyframe, to: Keyframe) => { running.push(el.animate([from, to], timing)); };
    // 先全部量完再放，量和放不交替。
    const jobs = bodies().map((body) => {
      const panel = panelOf(body);
      return { body, panel, key: body.dataset.ex!, top: body.getBoundingClientRect().top, height: panel?.offsetHeight ?? 0 };
    });
    for (const job of jobs) {
      const was = before.get(job.key);
      if (!was) continue;
      const delta = was.top - job.top;
      if (Math.abs(delta) > 0.5) play(job.body, { transform: `translateY(${delta}px)` }, { transform: 'translateY(0px)' });
      if (!job.panel || !job.height) continue;
      const to = next.has(job.key) ? 1 : 0;
      if (was.ratio === to) continue;
      const hide = (ratio: number) => (1 - ratio) * job.height;
      play(job.panel, { transform: `translateY(${-hide(was.ratio)}px)` }, { transform: `translateY(${-hide(to)}px)` });
      const inner = job.panel.firstElementChild as HTMLElement | null;
      if (inner) {
        play(inner,
          { transform: `translateY(${hide(was.ratio)}px)`, opacity: was.ratio },
          { transform: `translateY(${hide(to)}px)`, opacity: to });
      }
    }
    const batch = running;
    await Promise.allSettled(batch.map((animation) => animation.finished));
    if (mine !== turn) return;
    shown.value = open.value;
    folding.value = false;
    await nextTick();
    if (mine !== turn) return;
    for (const animation of batch) animation.cancel();
    running = [];
  };

  onBeforeUnmount(() => {
    turn += 1;
    for (const animation of running) animation.cancel();
    running = [];
  });

  return { open, shown, folding, toggle, set };
};

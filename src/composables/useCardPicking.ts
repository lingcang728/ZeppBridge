/**
 * 牌桌上挑牌（第三轮精修 A3 / B10，从 CardTable.vue 拆出来）：日牌点一下、往上抽或直接丢进箱子，都是挑。
 *
 * 点一下：牌先从手里抽出来一截，再沿弧线飞进箱子——飞的是**真牌本身**，到了箱子才 +1（`box.add` 推迟到落地，
 * 飞行被取消就回滚）。牌位留下一圈虚线「在收集箱里」；点它，一张牌从箱子飞回来、翻回正面（离开箱子那一刻就 −1），
 * 所以挑错了点一下就回来，不用先翻面确认（2026-12-25）。
 * 一叠（周 / 月）长按 450ms 整叠一起飞进去（不再撒六张替身），满了再长按就整叠拿回来。
 * 箱子那边把牌拿出去时（收集箱铺开时拖走），牌桌上对应的虚线轮廓翻回正面，不硬切（`lagBoxed` 慢一拍跟着箱子）。
 */
import { computed, nextTick, reactive, ref, watch, type Ref } from 'vue';
import { useCardCollection } from './useCardCollection';
import { flipCard, flyCardHome, flyFromBox, reducedMotion } from '../lib/motion/cards';
import { cardIdOf, pickableDates, type DeckDay, type DeckGroup } from '../lib/cards/deck';
import type { DeckSource } from '../lib/cards/sources';

const HOLD_MS = 450;
const DRAW_MS = 210;
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export type CardState = 'front' | 'confirm' | 'boxed';

export const useCardPicking = (options: {
  source: () => DeckSource;
  /** 牌桌这一刻在忙（发牌、推镜头、收牌）：不接受挑牌。 */
  busy: Ref<boolean>;
  /** 按牌的 id（日期 / 叠的 id）找到它的元素。 */
  cardOf: (id: string) => HTMLElement | null;
  /** 打断接力：还在发的牌先在很短时间里落定（点一张正在飞的牌，等它落下再抽）。 */
  settle?: () => Promise<void>;
  /** 一张牌 / 一叠开始飞向箱子（牌桌让背景深一下，1A·A6）。 */
  onFly?: () => void;
}) => {
  const box = useCardCollection();
  const boxEl = () => document.getElementById('card-collection-box');
  const key = () => options.source().key;
  /** 正从手里抽出来、还没起飞的牌：再点无效。 */
  const rising = new Set<string>();
  const holdId = ref<string | null>(null);
  /** 正在飞进箱子的牌（牌位已经是虚线轮廓，箱子还没 +1）。 */
  const flying = reactive(new Set<string>());
  /** 正在从箱子飞回来的牌（背面朝上，落定后翻回正面）。 */
  const returning = reactive(new Set<string>());
  /** 箱子里有的这一项的日子，慢一拍：箱子那边拿走一张，这里先翻面再换。 */
  const mine = computed(() => {
    const source = options.source();
    const idOf = source.idOfPick ?? ((pick: { key: string; date: string }) => (pick.key === source.key ? pick.date : null));
    const ids = box.picks.value.map(idOf).filter((id): id is string => !!id);
    return [...new Set([...ids, ...(source.extraBoxed?.() ?? [])])];
  });
  const lagBoxed = reactive(new Set<string>(mine.value));

  watch(mine, (now, before) => {
    const kept = new Set(now);
    for (const date of now) lagBoxed.add(date);
    for (const date of before ?? []) {
      if (kept.has(date) || !lagBoxed.has(date)) continue;
      const el = returning.has(date) ? null : options.cardOf(date);
      if (!el || reducedMotion()) { lagBoxed.delete(date); continue; }
      void flipCard(el, async () => { lagBoxed.delete(date); await nextTick(); });
    }
  });

  const stateOf = (id: string): CardState => {
    if (returning.has(id)) return 'confirm';
    if (flying.has(id) || lagBoxed.has(id)) return 'boxed';
    return 'front';
  };
  /** 真牌飞进箱子；落地才算数。 */
  const sendDay = async (day: DeckDay, el: HTMLElement, risen?: Animation) => {
    const { key: k, category } = options.source();
    const id = cardIdOf(day);
    options.onFly?.();
    const landed = flyCardHome(el, boxEl(), () => {
      box.add(day.pickKey ?? k, category, [day.date]);
      flying.delete(id);
    });
    flying.add(id);
    // 替身已经带着抽出来的样子接手了，真牌（此刻隐身）回到牌位。
    risen?.cancel();
    await nextTick();
    el.style.visibility = '';
    if (!(await landed)) flying.delete(id);
  };

  /**
   * 一叠日牌一起进箱子（拖成的一叠长按、1B·B3）：最上面那张替整叠飞，其余的同一刻隐身；落地才一起算数。
   */
  const sendDays = async (days: DeckDay[], el: HTMLElement) => {
    const { key: k, category } = options.source();
    const todo = days.filter((day) => day.has && stateOf(cardIdOf(day)) === 'front');
    if (!todo.length) return;
    const ids = todo.map(cardIdOf);
    const others = ids.map((id) => options.cardOf(id)).filter((card): card is HTMLElement => !!card && card !== el);
    options.onFly?.();
    for (const card of others) card.style.visibility = 'hidden';
    const landed = flyCardHome(el, boxEl(), () => {
      for (const day of todo) box.add(day.pickKey ?? k, category, [day.date]);
      for (const id of ids) flying.delete(id);
    });
    for (const id of ids) flying.add(id);
    await nextTick();
    el.style.visibility = '';
    for (const card of others) card.style.visibility = '';
    if (!(await landed)) for (const id of ids) flying.delete(id);
  };

  /** 从箱子拿回来：离开箱子那一刻 −1，飞回牌位后翻回正面。 */
  const takeBack = async (day: DeckDay, el: HTMLElement) => {
    const id = cardIdOf(day);
    returning.add(id);
    box.remove(day.pickKey ?? key(), [day.date]);
    options.source().release?.(id);
    lagBoxed.delete(id);
    await nextTick();
    await flyFromBox(boxEl(), el);
    await flipCard(el, async () => { returning.delete(id); await nextTick(); });
  };

  /** 牌自己身上有没有正在放的动画（发牌、扇回）。 */
  const inMotion = (el: HTMLElement) => el.getAnimations().some((a) => a.playState === 'running' || a.pending);

  const onDayClick = async (day: DeckDay, event: MouseEvent) => {
    const el = event.currentTarget as HTMLElement;
    const id = cardIdOf(day);
    // 同一张牌飞进 / 飞出箱子途中再点无效；发牌途中点它：先让它落定（≈120ms），再照常抽出来。
    if (!day.has || options.busy.value || flying.has(id) || returning.has(id) || rising.has(id)) return;
    if (inMotion(el) && options.settle) {
      await options.settle();
      if (options.busy.value) return;
    }
    if (stateOf(id) === 'boxed') { void takeBack(day, el); return; }
    void drawOut(day, el, id);
  };
  /** 从手里抽出来一截，再飞进箱子。 */
  const drawOut = async (day: DeckDay, el: HTMLElement, id: string) => {
    if (reducedMotion()) { void sendDay(day, el); return; }
    rising.add(id);
    const risen = el.animate([{ transform: 'none' }, { transform: 'translateY(-38%) rotate(-2deg) scale(1.03)' }], { duration: DRAW_MS, easing: 'cubic-bezier(.2, .9, .3, 1.15)', fill: 'forwards' });
    await risen.finished.catch(() => undefined);
    rising.delete(id);
    if (options.busy.value || !el.isConnected) { risen.cancel(); return; }
    void sendDay(day, el, risen);
  };

  /** 落定的那一下：这一叠亮一圈、角标弹出来（角标是 box 变了以后才渲染的，等一拍再找）。 */
  const settleGroup = async (el: HTMLElement) => {
    if (reducedMotion()) return;
    await nextTick();
    el.querySelector('.pcard-glow')?.animate([{ opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0 }], { duration: 520, easing: 'ease-out' });
    el.querySelector('.pcard-badge')?.animate([{ scale: '0.4', opacity: 0 }, { scale: '1.15', opacity: 1, offset: 0.55 }, { scale: '1' }], { duration: 380, easing: 'cubic-bezier(.3, 1.3, .5, 1)' });
  };

  /**
   * 整叠飞进箱子（或整叠拿回来）。一叠本身一直留在牌位上（它还要带着「已挑 7/7」）：
   * 只有封面那一张从叠上抽起来飞进去、到了再亮一下；拿回来是一张从箱子飞回来落进这一叠。
   */
  const pickGroup = async (group: DeckGroup, el: HTMLElement) => {
    if (options.source().kind === 'workouts') { await pickWorkoutGroup(group, el); return; }
    const dates = pickableDates(group);
    if (!dates.length) return;
    const { key: k, category } = options.source();
    if (dates.every((date) => box.has(k, date))) {
      box.remove(k, dates);
      await flyFromBox(boxEl(), el, { keep: true });
      await settleGroup(el);
      return;
    }
    options.onFly?.();
    const landed = await flyCardHome(el, boxEl(), () => box.add(k, category, dates), { keep: true });
    if (landed) await settleGroup(el);
  };

  /** 一叠运动：每次运动各自的键（`workout:<id>`）进箱子；整叠都在箱子里时整叠拿回来，并从任务的运动列表里撤掉。 */
  const pickWorkoutGroup = async (group: DeckGroup, el: HTMLElement) => {
    const source = options.source();
    const boxed = new Set(mine.value);
    if (!group.days.length) return;
    if (group.days.every((day) => boxed.has(cardIdOf(day)))) {
      for (const day of group.days) {
        box.remove(day.pickKey ?? source.key, [day.date]);
        source.release?.(cardIdOf(day));
      }
      await flyFromBox(boxEl(), el, { keep: true });
      await settleGroup(el);
      return;
    }
    options.onFly?.();
    const landed = await flyCardHome(el, boxEl(), () => {
      for (const day of group.days) if (!boxed.has(cardIdOf(day))) box.add(day.pickKey ?? source.key, source.category, [day.date]);
    }, { keep: true });
    if (landed) await settleGroup(el);
  };

  /** Shift+Enter：这一层能挑的全都飞进去（日牌一张接一张，不翻面确认）。 */
  const pickAll = async (days: DeckDay[] | null, groups: DeckGroup[] | null) => {
    if (options.busy.value) return;
    if (days) {
      const todo = days.filter((day) => day.has && stateOf(cardIdOf(day)) !== 'boxed');
      for (const [i, day] of todo.entries()) {
        const el = options.cardOf(cardIdOf(day));
        if (!el) continue;
        if (i) await wait(70);
        void sendDay(day, el);
      }
      return;
    }
    for (const group of groups ?? []) {
      const el = options.cardOf(group.id);
      const open = options.source().kind === 'workouts'
        ? group.days.some((day) => !mine.value.includes(cardIdOf(day)))
        : pickableDates(group).some((date) => !box.has(key(), date));
      if (el && open) void pickGroup(group, el);
    }
  };

  /* 长按一叠：450ms 后整叠收进箱子；没按满就是普通的点（展开）。 */
  let hold: { id: string; x: number; y: number; timer: number; done: boolean } | null = null;
  /** 按住一叠（周 / 月叠，或拖成的一叠日牌）：`action` 默认是整叠进箱子。 */
  const holdStart = (group: DeckGroup | { id: string }, event: PointerEvent, action?: (el: HTMLElement) => void) => {
    if (event.button !== 0 || options.busy.value) return;
    const el = event.currentTarget as HTMLElement;
    holdId.value = group.id;
    hold = { id: group.id, x: event.clientX, y: event.clientY, done: false, timer: window.setTimeout(() => {
      if (!hold) return;
      hold.done = true;
      holdId.value = null;
      if (action) action(el);
      else void pickGroup(group as DeckGroup, el);
    }, HOLD_MS) };
  };
  const holdMove = (event: PointerEvent) => {
    if (hold && !hold.done && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) holdEnd();
  };
  const holdEnd = () => {
    if (hold && !hold.done) { clearTimeout(hold.timer); hold = null; }
    holdId.value = null;
  };
  /** 这一下点击是长按刚放完的那一下：吞掉它（不展开）。 */
  const consumeHold = (): boolean => {
    const done = !!hold?.done;
    hold = null;
    return done;
  };

  return {
    holdId, stateOf,
    onDayClick, pickGroup, pickAll, sendDay, sendDays,
    holdStart, holdMove, holdEnd, consumeHold,
  };
};

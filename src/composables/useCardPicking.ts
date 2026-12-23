/**
 * 牌桌上的挑牌：点一下选中、再点一下取消；按住一张横着划过去，划到的整段都跟着选（或都取消），往回划就退回原样；
 * 按住 Shift 点一张，从上一次点的那张连到这一张。日牌选一天（一次运动），一叠选整叠里有记录的日子。
 *
 * 选中就是收集箱里有它（`useCardCollection`），这里不另存一份，牌面直接读 `picked`。
 */
import { computed, ref } from 'vue';
import { useCardCollection } from './useCardCollection';
import type { CardPick } from '../lib/bridge/types';
import { cardIdOf, spanBetween, type DeckDay, type DeckLevel } from '../lib/cards/deck';
import type { DeckSource } from '../lib/cards/sources';

const START_PX = 8;
type Item = { id: string; days: DeckDay[] };

export const useCardPicking = (options: {
  source: () => DeckSource;
  /** 最上面这一层。 */
  level: () => DeckLevel | null;
  /** 牌桌结构在变（推镜头、收牌、换范围）：不接受挑牌。 */
  blocked: () => boolean;
}) => {
  const box = useCardCollection();
  const picked = computed(() => {
    const source = options.source();
    const idOf = source.idOfPick ?? ((pick: { key: string; date: string }) => (pick.key === source.key ? pick.date : null));
    return new Set([...box.picks.value.map(idOf).filter((id): id is string => !!id), ...(source.extraBoxed?.() ?? [])]);
  });
  const usable = (days: readonly DeckDay[]) => days.filter((day) => day.has);
  const items = (): Item[] => {
    const level = options.level();
    if (!level) return [];
    return level.kind === 'days' ? level.days.map((day) => ({ id: cardIdOf(day), days: usable([day]) })) : level.groups.map((group) => ({ id: group.id, days: usable(group.days) }));
  };
  const full = (days: readonly DeckDay[]) => days.length > 0 && days.every((day) => picked.value.has(cardIdOf(day)));

  /** 只动真正要变的那几天；同一个键的攒成一次写。 */
  const setPicked = (days: readonly DeckDay[], want: (day: DeckDay) => boolean) => {
    const source = options.source();
    const now = picked.value;
    const add = new Map<string, string[]>();
    const drop = new Map<string, string[]>();
    for (const day of days) {
      const id = cardIdOf(day);
      if (want(day) === now.has(id)) continue;
      const list = now.has(id) ? drop : add;
      const key = day.pickKey ?? source.key;
      list.set(key, [...(list.get(key) ?? []), day.date]);
      if (now.has(id)) source.release?.(id);
    }
    for (const [key, dates] of add) box.add(key, source.category, dates);
    for (const [key, dates] of drop) box.remove(key, dates);
  };

  let anchor: string | null = null;
  const tap = (id: string, shift = false) => {
    if (options.blocked()) return;
    const all = items();
    const item = all.find((one) => one.id === id);
    if (!item?.days.length) return;
    const span = shift && anchor ? spanBetween(all, (one) => one.id, anchor, id) : [];
    anchor = id;
    if (span.length > 1) { setPicked(span.flatMap((one) => one.days), () => true); return; }
    const on = !full(item.days);
    setPicked(item.days, () => on);
  };
  /** 这一层全选；已经全选了就全取消。 */
  const toggleAll = () => {
    if (options.blocked()) return;
    const days = items().flatMap((one) => one.days);
    const on = !full(days);
    setPicked(days, () => on);
  };

  /* ---------- 按住横扫 ---------- */
  let sweep: { id: string; pointer: number; x: number; y: number; on: boolean; before: Set<string>; from: number; to: number } | null = null;
  const sweeping = ref(false);
  let swallow = false;
  const down = (event: PointerEvent, id: string) => {
    swallow = false;
    if (event.button !== 0 || options.blocked()) return;
    const from = items().findIndex((one) => one.id === id);
    if (from < 0) return;
    sweep = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, on: true, before: new Set(picked.value), from, to: from };
  };
  const move = (event: PointerEvent) => {
    if (!sweep || event.pointerId !== sweep.pointer) return;
    if (!sweeping.value) {
      if (Math.hypot(event.clientX - sweep.x, event.clientY - sweep.y) < START_PX) return;
      const first = items()[sweep.from];
      if (!first || options.blocked()) { sweep = null; return; }
      // 官网宣传片派发的是合成指针事件，抓不住也不影响横扫。
      try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* 见上 */ }
      sweeping.value = true;
      sweep.on = !full(first.days);
      setPicked(first.days, () => sweep!.on);
    }
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-card-id]')?.dataset.cardId;
    const all = items();
    const to = hit ? all.findIndex((one) => one.id === hit) : -1;
    if (to < 0 || to === sweep.to) return;
    const { from, before, on } = sweep;
    const inside = new Set(all.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((one) => one.days));
    const touched = all.slice(Math.min(from, to, sweep.to), Math.max(from, to, sweep.to) + 1).flatMap((one) => one.days);
    sweep.to = to;
    setPicked(touched, (day) => (inside.has(day) ? on : before.has(cardIdOf(day))));
  };
  const up = () => {
    if (sweeping.value && sweep) { swallow = true; anchor = items()[sweep.to]?.id ?? null; }
    sweep = null;
    sweeping.value = false;
  };
  /** Esc / 系统打断：这一趟划过的全部退回原样。 */
  const cancel = () => {
    const live = sweeping.value && sweep;
    if (live) setPicked(items().flatMap((one) => one.days), (day) => live.before.has(cardIdOf(day)));
    sweep = null;
    sweeping.value = false;
    return !!live;
  };
  /** 横扫刚松手跟着来的那一下 click 不算点牌。 */
  const consumeClick = () => { const hit = swallow; swallow = false; return hit; };

  /* ---------- 清空 / 撤回 ---------- */
  const lastCleared = ref<CardPick[] | null>(null);
  /** 清空整个箱子（交出去的就是整个箱子），留一份能撤回；从任务里带来的那几张也一起撤下。 */
  const clear = () => {
    const source = options.source();
    const days = items().flatMap((one) => one.days);
    // 任务里早就勾上的运动：桌上看得见的才撤（撤了要能原样放回来）。
    const extra = (source.extraBoxed?.() ?? []).filter((id) => !box.picks.value.some((pick) => source.idOfPick?.(pick) === id))
      .flatMap((id) => days.filter((day) => cardIdOf(day) === id));
    lastCleared.value = [...box.picks.value, ...extra.map((day) => ({ key: day.pickKey ?? source.key, category: source.category, date: day.date }))];
    box.clear();
    for (const day of extra) source.release?.(cardIdOf(day));
  };
  const undoClear = () => {
    for (const pick of lastCleared.value ?? []) box.add(pick.key, pick.category, [pick.date]);
    lastCleared.value = null;
  };

  return { picked, full, tap, toggleAll, sweeping, down, move, up, cancel, consumeClick, clear, undoClear, lastCleared };
};

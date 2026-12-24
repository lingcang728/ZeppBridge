/**
 * 某一天喝过的：记一笔、改一笔、删一笔、撤销刚才那一步。咖啡因和饮水面板共用。
 * 撤销只认这次打开面板以后做的事，一步一步往回退。
 */
import { computed, shallowRef, watch } from 'vue';
import { useDailyLog } from './useDailyLog';
import { backend } from '../lib/bridge';
import type { Drink, DrinkInput } from '../types/dailyLog';

type Step = { added: number } | { removed: Drink } | { changed: Drink; id: number };

export const useDrinks = (date: () => string, changed: () => void) => {
  const { log, error, load, write } = useDailyLog();
  const steps = shallowRef<Step[]>([]);
  /** 排着队还没写完的有几件。 */
  const waiting = shallowRef(0);
  const reload = () => load(date(), date());
  watch(date, () => { steps.value = []; void reload(); }, { immediate: true });

  /* 一件一件写：后一下要等前一下的编号，不然撤销会退错、改的会是已经不在的那笔。 */
  let line: Promise<unknown> = Promise.resolve();
  const act = (action: () => Promise<Step[]>): Promise<boolean> => {
    waiting.value += 1;
    const turn = line.then(async () => {
      let next = steps.value;
      const done = await write(async () => { next = await action(); });
      if (done) { steps.value = next; changed(); }
      waiting.value -= 1;
      if (!waiting.value) { const said = error.value; await reload(); if (!done) error.value = said; }
      return done;
    });
    line = turn;
    return turn;
  };
  const inputOf = ({ drunk_at, kind, name, volume_ml, caffeine_mg }: Drink): DrinkInput => ({ drunk_at, kind, name, volume_ml, caffeine_mg });
  /** 补回来的那笔编号是新的，更早那几步也要跟着认新编号。 */
  const renumber = (list: Step[], from: number, to: number): Step[] => list.map((step) => {
    if ('added' in step) return step.added === from ? { added: to } : step;
    return 'changed' in step && step.id === from ? { ...step, id: to } : step;
  });

  /** `got`：编号一到手就告诉调用方，不等重读——排在后面的那一下马上就要用。 */
  const add = (input: DrinkInput, got?: (id: number) => void) => act(async () => {
    const id = await backend.drinkSave(input);
    got?.(id);
    return [...steps.value, { added: id }];
  });
  const remove = (drink: Drink | (() => Drink)) => act(async () => {
    const one = typeof drink === 'function' ? drink() : drink;
    await backend.drinkDelete(one.id);
    return [...steps.value, { removed: one }];
  });
  /** 改一笔：先记上新的再删旧的，中途出错也不会两头都没有。`drink` 轮到它时才读，编号才是最新的。 */
  const change = (drink: () => Drink, input: DrinkInput, got?: (id: number) => void) => act(async () => {
    const old = drink();
    const id = await backend.drinkSave(input);
    try { await backend.drinkDelete(old.id); } catch (cause) { await backend.drinkDelete(id); throw cause; }
    got?.(id);
    return [...steps.value, { changed: old, id }];
  });
  const undo = () => act(async () => {
    const rest = steps.value.slice(0, -1);
    const step = steps.value[steps.value.length - 1];
    if (!step) return rest;
    if ('added' in step) { await backend.drinkDelete(step.added); return rest; }
    const old = 'changed' in step ? step.changed : step.removed;
    const id = await backend.drinkSave(inputOf(old));
    if ('changed' in step) await backend.drinkDelete(step.id);
    return renumber(rest, old.id, id);
  });
  return { log, error, write, waiting, busy: computed(() => waiting.value > 0), add, change, remove, undo, canUndo: computed(() => steps.value.length > 0) };
};

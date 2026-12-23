/**
 * 某一天喝过的：记一笔、删一笔、撤销刚才那一步。咖啡因和饮水面板共用。
 * 撤销只认这次打开面板以后做的事，一步一步往回退。
 */
import { computed, shallowRef, watch } from 'vue';
import { useDailyLog } from './useDailyLog';
import { backend } from '../lib/bridge';
import type { Drink, DrinkInput } from '../types/dailyLog';

type Step = { added: number } | { removed: Drink };

export const useDrinks = (date: () => string, changed: () => void) => {
  const { log, error, load, write } = useDailyLog();
  const steps = shallowRef<Step[]>([]);
  const busy = shallowRef(false);
  const reload = () => load(date(), date());
  watch(date, () => { steps.value = []; void reload(); }, { immediate: true });

  /** 一次只做一件：连点时后一下等不到前一下的编号，撤销会退错。 */
  const act = async (action: () => Promise<Step[]>) => {
    if (busy.value) return false;
    busy.value = true;
    let next = steps.value;
    const done = await write(async () => { next = await action(); });
    if (done) { steps.value = next; changed(); await reload(); }
    busy.value = false;
    return done;
  };
  const inputOf = ({ drunk_at, kind, name, volume_ml, caffeine_mg }: Drink): DrinkInput => ({ drunk_at, kind, name, volume_ml, caffeine_mg });

  const add = (input: DrinkInput) => act(async () => [...steps.value, { added: await backend.drinkSave(input) }]);
  const remove = (drink: Drink) => act(async () => { await backend.drinkDelete(drink.id); return [...steps.value, { removed: drink }]; });
  const undo = () => act(async () => {
    const rest = steps.value.slice(0, -1);
    const step = steps.value[steps.value.length - 1];
    if (!step) return rest;
    if ('added' in step) { await backend.drinkDelete(step.added); return rest; }
    // 补回来的那笔编号是新的，更早那步「记过它」也要跟着认新编号。
    const id = await backend.drinkSave(inputOf(step.removed));
    return rest.map((each) => ('added' in each && each.added === step.removed.id ? { added: id } : each));
  });
  return { log, error, write, busy, add, remove, undo, canUndo: computed(() => steps.value.length > 0) };
};

import { computed, ref } from 'vue';
import { tauriApi } from '../../composables/useTauriApi';
import { MANUAL_BODY_METRICS, type WeighIn } from '../../types/bodyEntries';

type Api = Pick<typeof tauriApi, 'bodyWeighIns' | 'bodyEntryAdd' | 'bodyEntryDelete' | 'bodyWeighInHide' | 'bodyWeighInRestore'>;

export const weighInKey = (entry: WeighIn) => `${entry.timestamp}-${entry.manual_batch_id ?? 'sync'}`;

/**
 * 最近几次称重，删了都能撤回。
 *
 * 同步来的那次后端只是藏起来，列表里照样给（`hidden`）。手动记的那次后端是真删，
 * 所以这里把刚删的留着，照同样的样子排在原位；撤回就是原样再记一次。
 */
export const useWeighIns = (limit: number, changed: () => void, api: Api = tauriApi) => {
  const stored = ref<WeighIn[]>([]);
  const erased = ref<WeighIn[]>([]);
  const list = computed(() => [...stored.value, ...erased.value]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit));

  const load = async () => {
    try { stored.value = await api.bodyWeighIns(limit); } catch { stored.value = []; }
  };
  const settle = async () => { await load(); changed(); };

  const add = async (at: string, readings: { metric: string; value: number }[]) => {
    const id = await api.bodyEntryAdd(at, readings);
    await settle();
    return stored.value.find((entry) => entry.manual_batch_id === id) ?? null;
  };
  const remove = async (entry: WeighIn) => {
    if (entry.manual_batch_id === null) await api.bodyWeighInHide(entry.timestamp);
    else {
      await api.bodyEntryDelete(entry.manual_batch_id);
      erased.value = [...erased.value, { ...entry, hidden: true }];
    }
    await settle();
  };
  const restore = async (entry: WeighIn) => {
    if (entry.manual_batch_id === null) await api.bodyWeighInRestore(entry.timestamp);
    else {
      const manual: readonly string[] = MANUAL_BODY_METRICS;
      await api.bodyEntryAdd(entry.timestamp, entry.readings.filter((r) => manual.includes(r.metric)).map(({ metric, value }) => ({ metric, value })));
      erased.value = erased.value.filter((item) => item.manual_batch_id !== entry.manual_batch_id);
    }
    await settle();
  };
  return { list, load, add, remove, restore };
};

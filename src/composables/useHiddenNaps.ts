import { ref, watch } from 'vue';
import { useSyncController } from './useSyncController';
import { isTauri, tauriApi, toUserMessage } from './useTauriApi';
import { useMessages } from '../i18n';
import { hiddenNapsMessages } from '../components/sleep/hiddenNaps.i18n';
import type { HiddenSleep } from '../types';

/** 只有这么短的记录才给「不是小睡」（后端同样拦）：一整夜不能隐藏。 */
export const NAP_HIDE_MAX_MINUTES = 240;

/** 误判的小睡：隐藏 / 放回，以及隐藏了哪些。 */
export const useHiddenNaps = () => {
  const t = useMessages(hiddenNapsMessages);
  const { dataRevision, markDataChanged } = useSyncController();
  const items = ref<HiddenSleep[]>([]);
  const busy = ref(false);
  const error = ref<string | null>(null);

  let seq = 0;
  const load = async () => {
    const mine = ++seq;
    if (!isTauri()) return;
    const next = await tauriApi.listHiddenSleep().catch(() => null);
    if (next && mine === seq) items.value = next;
  };
  const set = async (sleepId: string, napStart: string | null, hidden: boolean): Promise<boolean> => {
    if (busy.value || !isTauri()) return false;
    busy.value = true;
    error.value = null;
    try {
      await tauriApi.setSleepHidden(sleepId, napStart, hidden);
      markDataChanged();
      await load();
      return true;
    } catch (cause) {
      error.value = toUserMessage(cause, t.value.failed);
      return false;
    } finally {
      busy.value = false;
    }
  };
  watch(dataRevision, () => void load(), { immediate: true });

  return { items, busy, error, set };
};

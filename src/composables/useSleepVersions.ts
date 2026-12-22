import { ref, watch, type Ref } from 'vue';
import { useSyncController } from './useSyncController';
import { isTauri, tauriApi, toUserMessage } from './useTauriApi';
import { useMessages } from '../i18n';
import { sleepVersionsMessages } from '../components/sleep/sleepVersions.i18n';
import type { SleepVersion } from '../types';

/** 一晚睡眠被云端改掉之前的版本，和换回去。`moved` 收到换完以后的编号（编号由起止时刻拼成，会变）。 */
export const useSleepVersions = (sleepId: Ref<string>, moved: (sleepId: string) => Promise<unknown>) => {
  const t = useMessages(sleepVersionsMessages);
  const { dataRevision, markDataChanged } = useSyncController();
  const items = ref<SleepVersion[]>([]);
  const busy = ref(false);
  const error = ref<string | null>(null);

  let seq = 0;
  const load = async () => {
    const mine = ++seq;
    if (!isTauri() || !sleepId.value) return;
    const next = await tauriApi.listSleepVersions(sleepId.value).catch(() => []);
    if (mine === seq) items.value = next;
  };
  const choose = async (versionId: number): Promise<boolean> => {
    if (busy.value) return false;
    busy.value = true;
    error.value = null;
    try {
      const next = await tauriApi.chooseSleepVersion(versionId);
      // 先到新的编号再通知重读：反过来会拿旧编号读一次，闪一下「没找到」。
      if (next !== sleepId.value) await moved(next);
      markDataChanged();
      return true;
    } catch (cause) {
      error.value = toUserMessage(cause, t.value.failed);
      return false;
    } finally {
      busy.value = false;
    }
  };
  watch(sleepId, () => { items.value = []; });
  watch([dataRevision, sleepId], () => void load(), { immediate: true });

  return { items, busy, error, choose };
};

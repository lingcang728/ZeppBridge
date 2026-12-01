import { ref, watch, type Ref } from 'vue';
import { useSyncController } from './useSyncController';
import { isTauri, tauriApi, toUserMessage } from './useTauriApi';
import { useMessages } from '../i18n';
import { trimMessages } from '../components/workout/trim.i18n';

/** 裁掉运动头尾 / 撤销。只改本机；写完标一次数据变了，详情、序列、列表和个人纪录都按新数据重读。 */
export const useWorkoutTrim = (workoutId: Ref<string>) => {
  const t = useMessages(trimMessages);
  const { markDataChanged } = useSyncController();
  const open = ref(false);
  const busy = ref(false);
  const note = ref<string | null>(null);
  const error = ref<string | null>(null);

  const run = async (action: (id: string) => Promise<unknown>, done: string, failed: string) => {
    if (busy.value || !isTauri()) return;
    const id = workoutId.value;
    busy.value = true;
    note.value = null;
    error.value = null;
    try {
      await action(id);
      markDataChanged();
      if (id !== workoutId.value) return;
      open.value = false;
      note.value = done;
    } catch (cause) {
      if (id === workoutId.value) error.value = toUserMessage(cause, failed);
    } finally {
      busy.value = false;
    }
  };

  const show = () => { error.value = null; note.value = null; open.value = true; };
  const close = () => {
    if (busy.value) return;
    open.value = false;
    error.value = null;
  };
  const trim = (start: string, end: string) => run((id) => tauriApi.trimWorkout(id, start, end), t.value.done, t.value.failed);
  const undo = () => run((id) => tauriApi.removeWorkoutTrim(id), t.value.undone, t.value.undoFailed);

  watch(workoutId, () => { open.value = false; note.value = null; error.value = null; });

  return { open, busy, note, error, show, close, trim, undo };
};

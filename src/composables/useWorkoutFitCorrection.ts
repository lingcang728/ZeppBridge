import { ref, watch, type Ref } from 'vue';
import { open as showOpenDialog } from '@tauri-apps/plugin-dialog';
import { isTauri, tauriApi, toUserMessage } from './useTauriApi';
import { useSyncController } from './useSyncController';
import { useMessages } from '../i18n';
import { workoutDetailMessages } from '../views/WorkoutDetail.i18n';
import type { WorkoutFitOverride, WorkoutFitSets } from '../types';

/**
 * 「来源信息」里改这条运动数据的几个动作，共用一组状态。
 *
 * 从云端重取：在手机上改过这一场、这里还是旧的，点一下重拉汇总和明细。
 * #140：拿修正过的 .fit 顶替这条运动，或者撤回去。只改本机——Zepp 开放接口没有导入运动的端点。
 * 修正文件和云端都有逐组明细时，可以选逐组用哪一份（默认云端）。
 * 写完标一次数据变了，详情、序列、列表都按新数据重读。
 */
export const useWorkoutFitCorrection = (workoutId: Ref<string>) => {
  const t = useMessages(workoutDetailMessages);
  const { markDataChanged } = useSyncController();
  const override = ref<WorkoutFitOverride | null>(null);
  const sets = ref<WorkoutFitSets | null>(null);
  const busy = ref(false);
  const note = ref<string | null>(null);
  const error = ref<string | null>(null);

  const loadSets = async (id: string) => {
    const value = override.value ? await tauriApi.getWorkoutFitSets(id).catch(() => null) : null;
    if (id === workoutId.value) sets.value = value && value.fileSets > 0 && value.cloudSets > 0 ? value : null;
  };

  const load = async (id: string) => {
    override.value = null;
    sets.value = null;
    note.value = null;
    error.value = null;
    if (!isTauri() || !id) return;
    try {
      const value = await tauriApi.getWorkoutFitOverride(id);
      if (id === workoutId.value) { override.value = value; await loadSets(id); }
    } catch {
      // 读不到就当没有修正：按钮照样能用，导入时的错误会说清楚。
    }
  };

  const run = async (action: () => Promise<void>, failed = t.value.fitFailed) => {
    busy.value = true;
    note.value = null;
    error.value = null;
    try {
      await action();
      markDataChanged();
    } catch (cause) {
      error.value = toUserMessage(cause, failed);
    } finally {
      busy.value = false;
    }
  };

  const replace = async () => {
    if (busy.value || !isTauri()) return;
    const id = workoutId.value;
    const path = await showOpenDialog({
      title: t.value.fitDialogTitle,
      multiple: false,
      directory: false,
      filters: [{ name: 'FIT', extensions: ['fit', 'FIT'] }],
    });
    if (!path || typeof path !== 'string') return;
    await run(async () => {
      override.value = await tauriApi.importWorkoutFit(id, path);
      note.value = t.value.fitApplied;
      await loadSets(id);
    });
  };

  const restore = async () => {
    if (busy.value || !override.value) return;
    const id = workoutId.value;
    await run(async () => {
      await tauriApi.removeWorkoutFit(id);
      override.value = null;
      sets.value = null;
      note.value = t.value.fitRestored;
    });
  };

  const chooseSets = async (fromFile: boolean) => {
    if (busy.value || !sets.value || sets.value.fromFile === fromFile) return;
    const id = workoutId.value;
    await run(async () => {
      const next = await tauriApi.setWorkoutFitSets(id, fromFile);
      if (id === workoutId.value) sets.value = next;
    }, t.value.fitSetsFailed);
  };

  const refetch = async () => {
    if (busy.value || !isTauri()) return;
    const id = workoutId.value;
    await run(async () => {
      const outcome = await tauriApi.refetchWorkout(id);
      if (id === workoutId.value) note.value = outcome === 'updated' ? t.value.refetchDone : t.value.refetchKept;
    }, t.value.refetchFailed);
  };

  watch(workoutId, (id) => void load(id), { immediate: true });

  return { override, sets, busy, note, error, replace, restore, refetch, chooseSets };
};

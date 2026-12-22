import { computed, onMounted, ref } from 'vue';
import { transferMessages } from '../components/transfer/transfer.i18n';
import { useMessages } from '../i18n';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { today } from '../lib/currentDay';
import { formatBytes } from '../lib/format';
import { collectPreferences, stashPreferences } from '../lib/transfer/preferences';
import type { PendingRestore, TransferPreview, TransferSummary } from '../types';

const FILTERS = [{ name: 'ZeppBridge', extensions: ['zip'] }];

/** 换机与重装的状态和动作：打包带走；选包、核对、替换并重启。 */
export const useTransfer = () => {
  const t = useMessages(transferMessages);
  const summary = ref<TransferSummary | null>(null);
  const pending = ref<PendingRestore | null>(null);
  const preview = ref<TransferPreview | null>(null);
  const packagePath = ref('');
  const withPreferences = ref(true);
  const busy = ref<'export' | 'inspect' | 'stage' | 'cancel' | null>(null);
  const error = ref('');
  const note = ref('');

  const run = async (kind: NonNullable<typeof busy.value>, fallback: string, work: () => Promise<void>) => {
    if (busy.value) return;
    busy.value = kind;
    error.value = '';
    note.value = '';
    try {
      await work();
    } catch (cause) {
      error.value = toUserMessage(cause, fallback);
    } finally {
      busy.value = null;
    }
  };

  const load = async () => {
    if (!isDesktop()) return;
    [summary.value, pending.value] = await Promise.all([
      backend.getTransferSummary().catch(() => null),
      backend.getPendingRestore().catch(() => null),
    ]);
  };

  const exportPackage = () => run('export', t.value.saveFailed, async () => {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: `ZeppBridge-transfer-${dayKey(today())}.zip`, filters: FILTERS });
    if (!path) return;
    const bytes = await backend.exportTransfer(path, withPreferences.value ? collectPreferences() : null);
    note.value = t.value.saved(formatBytes(bytes));
  });

  const pickPackage = () => run('inspect', t.value.readFailed, async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, directory: false, filters: FILTERS });
    if (typeof path !== 'string') return;
    preview.value = null;
    packagePath.value = path;
    preview.value = await backend.inspectTransfer(path);
  });

  const restart = () => backend.restartForRestore();

  const replaceAndRestart = () => run('stage', t.value.readFailed, async () => {
    const staged = await backend.stageTransfer(packagePath.value);
    /* 偏好和库同一刻换：先存着，下次启动最早的时候写进去。 */
    stashPreferences(withPreferences.value ? staged.preferences : null);
    pending.value = staged.pending;
    preview.value = null;
    await restart();
  });

  const cancelRestore = () => run('cancel', t.value.readFailed, async () => {
    await backend.cancelPendingRestore();
    stashPreferences(null);
    pending.value = null;
  });

  const tooNew = computed(() => preview.value?.compatibility === 'future_schema_refused');
  onMounted(() => void load());

  return { t, summary, pending, preview, withPreferences, busy, error, note, tooNew, exportPackage, pickPackage, replaceAndRestart, restart, cancelRestore };
};

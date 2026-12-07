<script setup lang="ts">
/* Beta 实验室里的 unstrap（Helio Strap 的开源伴侣应用）两行：
   导入它的备份 zip（走和「从别处导入」同一条路，导入记录在运动页能整批撤销）；
   关联它的自动备份文件夹，有新的一份就自己导入；
   把本机的数据导出成它的备份格式。 */
import { computed, onMounted, ref } from 'vue';
import SegmentTrack from '../../../components/SegmentTrack.vue';
import { tauriApi, toUserMessage } from '../../../composables/useTauriApi';
import { useSyncController } from '../../../composables/useSyncController';
import { useMessages } from '../../../i18n';
import { isDesktop } from '../../../lib/bridge';
import { displayDateTimeFormatter } from '../../../lib/dateTime';
import type { UnstrapFolder } from '../../../types/imports';
import { workoutImportMessages } from '../../../components/workout/workoutImport.i18n';
import { importReportText } from '../../../lib/importReportText';
import { labsMessages } from './labs.i18n';
import LabRowText from './LabRowText.vue';

const t = useMessages(labsMessages);
const w = useMessages(workoutImportMessages);
const { markDataChanged } = useSyncController();

const busy = ref(false);
const note = ref('');
const error = ref('');

const importBackup = async () => {
  if (busy.value) return;
  error.value = ''; note.value = '';
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const chosen = await open({ multiple: false, directory: false, filters: [{ name: w.value.filter.unstrap, extensions: ['zip'] }] });
    const path = Array.isArray(chosen) ? chosen[0] : chosen;
    if (!path) return;
    busy.value = true; note.value = w.value.reading;
    const report = await tauriApi.importWorkouts('unstrap', [path]);
    note.value = importReportText(report, w.value);
    if (report.added || report.health_added) markDataChanged();
  } catch (cause) { note.value = ''; error.value = toUserMessage(cause, w.value.failed); }
  finally { busy.value = false; }
};

/* 关联的备份文件夹：后端每十分钟看一眼（src-tauri/src/unstrap_folder.rs）。 */
const folder = ref<UnstrapFolder | null>(null);
const folderError = ref('');
const folderBusy = ref(false);
const runFolder = async (action: 'state' | 'set' | 'clear' | 'resume' | 'check', path?: string) => {
  if (folderBusy.value) return;
  folderBusy.value = true; folderError.value = '';
  try {
    folder.value = await tauriApi.unstrapFolder(action, path);
  } catch (cause) { folderError.value = toUserMessage(cause, w.value.failed); }
  finally { folderBusy.value = false; }
};
const pickFolder = async () => {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const chosen = await open({ multiple: false, directory: true, title: t.value.unstrapFolderPick });
    if (typeof chosen === 'string') await runFolder('set', chosen);
  } catch (cause) { folderError.value = toUserMessage(cause, w.value.failed); }
};
const folderStatus = computed(() => {
  const state = folder.value;
  if (!state?.path) return '';
  if (state.paused) return t.value.unstrapFolderPaused;
  if (!state.last) return t.value.unstrapFolderWaiting;
  const when = displayDateTimeFormatter({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(state.last.at));
  if (state.last.failed) return t.value.unstrapFolderFailed(when);
  const parts = [];
  if (state.last.added) parts.push(w.value.added(state.last.added));
  if (state.last.health_added) parts.push(w.value.health(state.last.health_added));
  return `${when} · ${parts.join(' · ') || w.value.nothingNew}`;
});
onMounted(() => { if (isDesktop()) void runFolder('state'); });

/* 导出：范围用天数，0 表示全部。 */
const RANGES = [30, 90, 365, 0] as const;
const range = ref<number>(90);
const rangeItems = computed(() => RANGES.map((days) => ({
  value: days,
  label: days ? t.value.unstrapRangeDays(days) : t.value.unstrapRangeAll,
})));
const exported = ref<{ path: string; workouts: number } | null>(null);
const exportError = ref('');

const exportForUnstrap = async () => {
  if (busy.value) return;
  busy.value = true; exportError.value = ''; exported.value = null;
  try {
    const result = await tauriApi.exportForUnstrap(range.value || null);
    exported.value = { path: result.path, workouts: result.workouts };
  } catch (cause) { exportError.value = toUserMessage(cause, w.value.failed); }
  finally { busy.value = false; }
};

const showExport = async () => {
  if (!exported.value) return;
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
  await revealItemInDir(exported.value.path).catch(() => undefined);
};
</script>

<template>
  <div class="s-row">
    <div class="s-row-main">
      <LabRowText :title="t.unstrapImportTitle" :detail="t.unstrapImportSub" />
      <Transition name="notice"><span v-if="note" class="s-row-sub unstrap-note" role="status">{{ note }}</span></Transition>
      <Transition name="notice"><span v-if="error" class="api-error" role="alert">{{ error }}</span></Transition>
    </div>
    <div class="s-row-control">
      <button class="button secondary" type="button" data-setting="labs-unstrap-import" :disabled="busy" @click="importBackup">{{ t.unstrapImportButton }}</button>
    </div>
  </div>
  <div class="s-row unstrap-row">
    <div class="s-row-main">
      <LabRowText :title="t.unstrapFolderTitle" :detail="t.unstrapFolderSub" />
      <Transition name="notice"><span v-if="folder?.path" class="s-row-sub unstrap-path">{{ folder.path }}</span></Transition>
      <Transition name="notice"><span v-if="folderStatus" class="s-row-sub unstrap-note" role="status">{{ folderStatus }}</span></Transition>
      <Transition name="notice"><span v-if="folderError" class="api-error" role="alert">{{ folderError }}</span></Transition>
    </div>
    <div class="s-row-control unstrap-export">
      <!-- 关联 / 取消关联时两组按钮交叉淡换。 -->
      <Transition name="list-swap" mode="out-in">
        <span v-if="folder?.path" key="linked" class="unstrap-export">
          <button v-if="folder.paused" class="button secondary" type="button" :disabled="folderBusy" @click="runFolder('resume')">{{ t.unstrapFolderResume }}</button>
          <button v-else class="button secondary" type="button" :disabled="folderBusy" @click="runFolder('check')">{{ t.unstrapFolderCheck }}</button>
          <button class="button secondary" type="button" :disabled="folderBusy" @click="runFolder('clear')">{{ t.unstrapFolderClear }}</button>
        </span>
        <button v-else key="pick" class="button secondary" type="button" data-setting="labs-unstrap-folder" :disabled="folderBusy" @click="pickFolder">{{ t.unstrapFolderButton }}</button>
      </Transition>
    </div>
  </div>
  <div class="s-row unstrap-row">
    <div class="s-row-main">
      <LabRowText :title="t.unstrapExportTitle" :detail="t.unstrapExportSub" />
      <!-- 结果、报错、状态行出现 / 消失时高度跟着收放、淡入淡出（全局的 notice 过渡），不一帧顶开下面的行。 -->
      <Transition name="notice">
        <span v-if="exported" class="s-row-sub unstrap-note" role="status">
          {{ t.unstrapExported(exported.workouts) }}
          <button class="why-link" type="button" @click="showExport">{{ t.unstrapShow }}</button>
        </span>
      </Transition>
      <Transition name="notice"><span v-if="exportError" class="api-error" role="alert">{{ exportError }}</span></Transition>
    </div>
    <div class="s-row-control unstrap-export">
      <SegmentTrack compact :items="rangeItems" :model-value="range" :aria-label="t.unstrapRange" :disabled="busy"
        @update:model-value="(value: string | number) => { range = Number(value); }" />
      <button class="button secondary" type="button" data-setting="labs-unstrap-export" :disabled="busy" @click="exportForUnstrap">{{ t.unstrapExportButton }}</button>
    </div>
  </div>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
/* 按钮一多就换到下一行，不把说明挤成窄窄一条。 */
.unstrap-row { flex-wrap: wrap; }
.unstrap-row > .s-row-main { flex: 1 1 18em; min-width: 0; }
.unstrap-row > .s-row-control { margin-inline-start: auto; }
.unstrap-note { color: var(--accent); }
.unstrap-path { overflow-wrap: anywhere; }
.unstrap-note .why-link { margin-inline-start: 6px; font-size: inherit; }
.unstrap-export { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
</style>

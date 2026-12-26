<script setup lang="ts">
/* 「导出全部运动（FIT）」：本机全部运动一次打包成 zip，一次运动一个 .fit，不限时间跨度，换平台时用。
 * 只导几条走运动列表的多选。没有逐秒明细的运动写不出 FIT，导完如实说有几次、去哪里补。 */
import { ref } from 'vue';
import { backend, isDesktop, toUserMessage } from '../../../lib/bridge';
import type { FitArchiveResult } from '../../../lib/bridge/types';
import { dayKey } from '../../../lib/aiTask/bridgeScale';
import { today } from '../../../lib/currentDay';
import { useMessages } from '../../../i18n';
import { archiveCardMessages } from './archive.i18n';
import FoldTransition from '../../../components/FoldTransition.vue';
import { useBriefNote } from '../../../composables/settings/useBriefNote';

const a = useMessages(archiveCardMessages);
const busy = ref(false);
const progress = ref<{ done: number; total: number } | null>(null);
const result = ref<FitArchiveResult | null>(null);
/* 全部导出了就 6 秒后收；有没导出来的，要人去补，留着。 */
useBriefNote(result, null, (value) => Boolean(value?.exported && !value.without_detail && !value.failed));
const error = ref('');

const run = async () => {
  if (busy.value) return;
  error.value = ''; result.value = null;
  busy.value = true;
  let unlisten: (() => void) | null = null;
  try {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({
      defaultPath: `ZeppBridge-FIT-${dayKey(today())}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (!path) return;
    unlisten = await backend.listen<{ done: number; total: number }>('fit-archive://progress', (next) => { progress.value = next; });
    result.value = await backend.saveFitArchive(path);
  } catch (cause) {
    error.value = toUserMessage(cause, a.value.takeFailed);
  } finally {
    unlisten?.();
    progress.value = null;
    busy.value = false;
  }
};
</script>

<template>
  <div class="s-row">
    <div class="s-row-main">
      <span class="s-row-title">{{ a.fitTitle }}</span>
      <span class="s-row-sub">{{ a.fitSub }}</span>
      <FoldTransition><span v-if="result" class="fit-result">
        <span class="s-row-sub" role="status">{{ result.exported ? a.fitDone(result.exported) : a.fitNone }}</span>
        <span v-if="result.without_detail" class="s-row-sub">{{ a.fitWithoutDetail(result.without_detail) }}</span>
        <span v-if="result.failed" class="s-row-sub fit-error">{{ a.fitFailed(result.failed) }}</span>
      </span></FoldTransition>
      <FoldTransition><span v-if="error" class="s-row-sub fit-error" role="alert">{{ error }}</span></FoldTransition>
    </div>
    <div class="s-row-control">
      <button class="button secondary" type="button" :disabled="busy || !isDesktop()" @click="run">{{ progress ? `${progress.done}/${progress.total}` : a.takeButton }}</button>
    </div>
  </div>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.fit-result { display: grid; gap: 2px; }
.fit-error { color: var(--danger, var(--warning)); }
</style>

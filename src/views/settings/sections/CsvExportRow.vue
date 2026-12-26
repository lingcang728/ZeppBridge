<script setup lang="ts">
/* 「导出表格」：选一段日期和几类数据，存成一个 CSV（和 CLI `export --format csv` 同一个转换器）。
 * 每日汇总、睡眠、心率、运动四类，至少勾一类；跨度最多一年（后端 MAX_EXPORT_RANGE_DAYS）。 */
import { computed, ref } from 'vue';
import SegmentTrack from '../../../components/SegmentTrack.vue';
import { backend, isDesktop, toUserMessage } from '../../../lib/bridge';
import { dayKey } from '../../../lib/aiTask/bridgeScale';
import { today } from '../../../lib/currentDay';
import { useMessages } from '../../../i18n';
import { settingsMessages } from '../../Settings.i18n';
import { archiveCardMessages } from './archive.i18n';
import FoldTransition from '../../../components/FoldTransition.vue';
import { useBriefNote } from '../../../composables/settings/useBriefNote';
import type { ExportDataType } from '../../../types';

const t = useMessages(settingsMessages);
const a = useMessages(archiveCardMessages);

const spans = computed(() => [
  { value: 30, label: t.value.days(30) },
  { value: 90, label: t.value.days(90) },
  { value: 365, label: a.value.year },
]);
const span = ref<number>(30);

const KINDS = ['daily_activity', 'sleep', 'heart_rate', 'workouts'] as const satisfies readonly ExportDataType[];
type Kind = (typeof KINDS)[number];
const kindLabel = computed<Record<Kind, string>>(() => ({
  daily_activity: a.value.csvDaily,
  sleep: a.value.csvSleep,
  heart_rate: a.value.csvHeart,
  workouts: a.value.csvWorkouts,
}));
const picked = ref<Kind[]>(['daily_activity', 'sleep', 'workouts']);
const toggle = (kind: Kind) => {
  picked.value = picked.value.includes(kind) ? picked.value.filter((k) => k !== kind) : KINDS.filter((k) => k === kind || picked.value.includes(k));
};

const busy = ref(false);
const note = ref('');
useBriefNote(note, '');
const error = ref('');

const run = async () => {
  if (busy.value || !picked.value.length) return;
  error.value = ''; note.value = '';
  const end = today();
  const start = new Date(end);
  start.setDate(start.getDate() - (span.value - 1));
  try {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({
      defaultPath: `ZeppBridge-${dayKey(start)}-${dayKey(end)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (!path) return;
    busy.value = true;
    const result = await backend.saveCsvExport(
      { scope: { kind: 'dateRange', start: dayKey(start), end: dayKey(end) }, dataTypes: [...picked.value] },
      path,
    );
    note.value = a.value.csvDone(result.record_count);
  } catch (cause) {
    error.value = toUserMessage(cause, a.value.takeFailed);
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <div class="s-row">
    <div class="s-row-main">
      <span class="s-row-title">{{ a.csvTitle }}</span>
      <span class="s-row-sub">{{ a.csvSub }}</span>
      <div class="csv-kinds" role="group" :aria-label="a.csvTitle">
        <button
          v-for="kind in KINDS"
          :key="kind"
          type="button"
          class="csv-kind"
          :class="{ on: picked.includes(kind) }"
          :aria-pressed="picked.includes(kind)"
          :disabled="busy"
          @click="toggle(kind)"
        >{{ kindLabel[kind] }}</button>
      </div>
      <FoldTransition><span v-if="note" class="s-row-sub" role="status">{{ note }}</span></FoldTransition>
      <FoldTransition><span v-if="error" class="s-row-sub csv-error" role="alert">{{ error }}</span></FoldTransition>
    </div>
    <div class="s-row-control">
      <SegmentTrack compact :model-value="span" :items="spans" :aria-label="a.csvTitle" @update:model-value="(value) => (span = Number(value))" />
      <button class="button secondary" type="button" :disabled="busy || !picked.length || !isDesktop()" @click="run">{{ a.takeButton }}</button>
    </div>
  </div>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.csv-kinds { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.csv-kind {
  padding: 3px 11px;
  border: 1px solid var(--line-control);
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-xs);
  cursor: pointer;
  transition: color .2s ease, background-color .2s ease, border-color .2s ease;
}
.csv-kind:hover:not(:disabled) { color: var(--ink); }
.csv-kind::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 20%, transparent); vertical-align: 1px; transition: background .2s ease; }
.csv-kind.on { background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); }
.csv-kind.on::before { background: var(--accent); }
.csv-kind:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.csv-error { color: var(--danger, var(--warning)); }
</style>

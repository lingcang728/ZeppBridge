<script setup lang="ts">
/* 导出与分享：JSON / CSV / GPX / FIT（FIT 只在桌面应用里）。台前调度（2026-11-13）起单独一张卡。
   第三轮 B6：「交给 AI」在头部右上角的「问 AI」胶囊，这里不再分两档。
   .deliver-card 类名有人用：落地页演示片（views/landing/film/chapters/read.ts）按它找这张卡。 */
import { computed, ref } from 'vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import SegmentTrack from '../SegmentTrack.vue';
import type { ExportFormat } from '../../composables/useWorkoutDetail';
import { isTauri } from '../../composables/useTauriApi';
import { useMessages } from '../../i18n';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';

const props = defineProps<{ exportBusy: boolean; exportedNote: string | null; actionError: string | null; hasSplits?: boolean; hasIntervals?: boolean }>();
const format = defineModel<ExportFormat>('format', { required: true });
const emit = defineEmits<{ export: []; saveSplitsCsv: [intervalsOnly: boolean] }>();
const t = useMessages(workoutDetailMessages);
const FORMATS: ExportFormat[] = ['json', 'csv', 'gpx', 'fit'];
/** CSV 能只要分段或只要间歇：选 CSV 时多一排档，按钮始终只有一枚。 */
type Part = 'all' | 'splits' | 'intervals';
const picked = ref<Part>('all');
const parts = computed(() => [
  { value: 'all' as Part, label: t.value.csvAll },
  ...(props.hasSplits && isTauri() ? [{ value: 'splits' as Part, label: t.value.csvSplits }] : []),
  ...(props.hasIntervals && isTauri() ? [{ value: 'intervals' as Part, label: t.value.csvIntervals }] : []),
]);
const part = computed<Part>({
  get: () => (format.value === 'csv' && parts.value.some((item) => item.value === picked.value) ? picked.value : 'all'),
  set: (value) => { picked.value = value; },
});
const goLabel = computed(() => (part.value === 'splits' ? t.value.saveSplitsCsv : part.value === 'intervals' ? t.value.saveIntervalsCsv
  : format.value === 'fit' ? t.value.saveFit : t.value.exportGo(format.value.toUpperCase())));
const go = () => { if (part.value === 'all') emit('export'); else emit('saveSplitsCsv', part.value === 'intervals'); };
</script>

<template>
  <section class="surface-card side-card deliver-card" :aria-label="t.exportAria">
    <div class="section-head"><h2>{{ t.exportTitle }}</h2></div>
    <SegmentTrack
      fill
      compact
      :items="FORMATS.filter((item) => item !== 'fit' || isTauri()).map((item) => ({ value: item, label: item.toUpperCase() }))"
      :model-value="format"
      :disabled="exportBusy"
      :aria-label="t.exportFormatAria"
      @update:model-value="(value) => { format = value as ExportFormat; }"
    />
    <FoldTransition>
      <div v-if="format === 'csv' && parts.length > 1" class="parts"><SegmentTrack fill compact :items="parts" :model-value="part" :disabled="exportBusy" :aria-label="t.exportFormatAria" @update:model-value="part = $event as Part" /></div>
    </FoldTransition>
    <button class="button wide" type="button" :disabled="exportBusy" @click="go">{{ goLabel }}</button>
    <p v-if="exportedNote" class="action-note ok" role="status"><Icon name="circle-check" :size="13" />{{ exportedNote }}</p>
    <p v-if="actionError" class="action-note bad" role="alert"><Icon name="warning" :size="13" />{{ actionError }}</p>
  </section>
</template>

<style scoped>
.side-card { padding: 16px 18px 18px; border-radius: var(--radius-lg); }
.section-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.section-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
.wide { width: 100%; min-height: 42px; margin-top: 12px; }
.parts { padding-top: 8px; }
.action-note { display: inline-flex; align-items: center; gap: 6px; margin: 10px 0 0; font-size: var(--fs-sm); }
.action-note.ok { color: var(--accent); } .action-note.bad { color: var(--danger); }
</style>

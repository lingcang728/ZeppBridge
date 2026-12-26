<script setup lang="ts">
/* 运动详情的「来源信息」小卡。它放在哪一列由页面按两列实际高度决定（放进更矮的那列），
   两列底部尽量齐平，不再有一边空出一大片。
   只列来处，不放按钮：重取、换 .fit、裁剪、写信都在右上角的「⋯」（WorkoutMoreMenu.vue）。 */
import { computed } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import type { WorkoutMetrics } from '../../composables/useWorkoutDetail';
import type { WorkoutFitOverride, WorkoutFitSets } from '../../types';
import { dataProviderLabel } from '../../lib/labels';
import { formatDistance, formatTime } from '../../lib/format';
import { useMessages } from '../../i18n';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';
import { trimMessages } from './trim.i18n';

const props = defineProps<{
  workout: WorkoutMetrics;
  deviceName: string;
  syncBadge: string;
  fit: { override: WorkoutFitOverride | null; sets: WorkoutFitSets | null; busy: boolean };
}>();
const emit = defineEmits<{ chooseSets: [fromFile: boolean] }>();
const t = useMessages(workoutDetailMessages);
const c = useMessages(trimMessages);
const setItems = computed(() => [{ value: 'cloud', label: t.value.fitSetsCloud }, { value: 'file', label: t.value.fitSetsFile }]);
// 从 GPX / Strava / Apple 健康导入的运动（core::storage::imports）：没经过 Zepp 云端。
const imported = (workout: WorkoutMetrics) => workout.type_source === 'imported';
</script>

<template>
  <section class="surface-card meta-card" :aria-label="t.provenanceAria">
    <div class="section-head"><h2>{{ t.provenanceTitle }}</h2></div>
    <dl>
      <div><dt>{{ t.provenanceProvider }}</dt><dd>{{ imported(workout) ? t.provenanceImported : dataProviderLabel() }}</dd></div>
      <div><dt>{{ imported(workout) ? t.provenanceImportedAt : t.provenanceSynced }}</dt><dd>{{ syncBadge }}</dd></div>
      <div><dt>{{ t.provenanceDevice }}</dt><dd>{{ deviceName }}</dd></div>
      <div v-if="workout.cloud_summary?.external_sensors?.length"><dt>{{ t.provenanceSensors }}</dt><dd>{{ workout.cloud_summary.external_sensors.join(' · ') }}</dd></div>
      <template v-if="fit.override">
        <div class="fit-row"><dt>{{ t.provenanceFit }}</dt><dd>{{ fit.override.fileName ?? '.fit' }}</dd></div>
        <div v-if="fit.override.originalDistanceM"><dt>{{ t.fitCloudDistance }}</dt><dd>{{ formatDistance(fit.override.originalDistanceM) }}</dd></div>
        <div v-if="fit.sets" class="sets-row">
          <dt>{{ t.fitSets }}</dt>
          <dd><SegmentTrack compact no-wrap :items="setItems" :model-value="fit.sets.fromFile ? 'file' : 'cloud'" :disabled="fit.busy" :aria-label="t.fitSets" @update:model-value="emit('chooseSets', $event === 'file')" /></dd>
        </div>
      </template>
      <div v-if="workout.local_trim">
        <dt>{{ c.original }}</dt>
        <dd>{{ formatTime(workout.local_trim.originalStartTime) }}–{{ formatTime(workout.local_trim.originalEndTime) }}<template v-if="workout.local_trim.originalDistanceM"> · {{ formatDistance(workout.local_trim.originalDistanceM) }}</template></dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.meta-card { padding: 16px 18px 18px; border-radius: var(--radius-lg); }
.section-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.section-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
dl { display: grid; gap: 8px; margin: 0; }
dl > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; min-width: 0; }
dt { color: var(--muted); font-size: var(--fs-sm); }
dd { margin: 0; color: var(--ink); font-size: var(--fs-sm); overflow-wrap: anywhere; text-align: right; }
.fit-row dd { color: var(--accent); }
dl > .sets-row { align-items: center; }
</style>

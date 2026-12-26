<script setup lang="ts">
/* 睡眠日档的一晚。自己是一个组件：列表一批批往下补时，前面已经画好的几百行不跟着重画。 */
import { computed } from 'vue';
import type { SleepSession } from '../../types';
import { formatDate, formatDuration, formatTime } from '../../lib/format';
import { localDay } from '../../lib/album/album';
import { timelineKey } from '../../lib/scroll/scrollbar';
import { useMessages } from '../../i18n';
import RecordRow from '../RecordRow.vue';
import ArtTile from '../art/ArtTile.vue';
import NightJournalMark from '../sleepJournal/NightJournalMark.vue';
import StageRing from './StageRing.vue';
import SleepNightMark from './SleepNightMark.vue';
import { albumMessages } from './album.i18n';
import { isMainSleep, nightOf, nightScore, stagesOf, wakeDay } from './night';

const props = defineProps<{ session: SleepSession; axis: { from: number; to: number } | null }>();
const t = useMessages(albumMessages);
const score = computed(() => nightScore(props.session));
const stages = computed(() => stagesOf(props.session));
const hasStages = computed(() => Object.values(stages.value).some((minutes) => typeof minutes === 'number' && minutes > 0));
const day = computed(() => formatDate(props.session.start_time, 'auto'));
const length = computed(() => formatDuration(props.session.duration_minutes));
</script>

<template>
  <RecordRow
    :data-album-day="localDay(session.start_time)" :data-timeline="timelineKey(session.start_time)"
    :to="{ name: 'SleepDetail', params: { sleepId: session.sleep_id } }" category="sleep"
    :title="length" :detail="`${day} ${formatTime(session.start_time)} – ${formatTime(session.end_time)}`"
  >
    <template #mark>
      <StageRing v-if="score !== null || hasStages" class="night-ring" :data-album-mark="session.sleep_id" :stages="stages" :value="score" :stroke="4.6"
        :label="score !== null ? t.scoreLabel(score) : undefined" />
      <ArtTile v-else name="night-moon" />
    </template>
    <template #aside>
      <SleepNightMark v-bind="nightOf(session)" :axis="axis">
        <!-- 睡前日志钉在横线正中：不占位置，各行横线的起止照样对齐。 -->
        <NightJournalMark v-if="isMainSleep(session)" :date="wakeDay(session)" :flight="`face:${session.sleep_id}`" :label="`${day} · ${length}`" />
      </SleepNightMark>
    </template>
  </RecordRow>
</template>

<style scoped>
.night-ring { width: 66px; height: 66px; }
</style>

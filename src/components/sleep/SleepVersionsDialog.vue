<script setup lang="ts">
/* 同一晚的几份记录：现在用的在最上面，别的每份一个「用这份」。 */
import ModalDialog from '../ModalDialog.vue';
import { useMessages } from '../../i18n';
import { formatDuration, formatTimeWithPeriod, isFiniteNumber } from '../../lib/format';
import type { SleepSession, SleepVersion } from '../../types';
import { sleepVersionsMessages } from './sleepVersions.i18n';

defineProps<{ session: SleepSession; items: SleepVersion[]; busy: boolean; error: string | null; origin?: HTMLElement | null }>();
const emit = defineEmits<{ close: []; choose: [id: number] }>();
const t = useMessages(sleepVersionsMessages);
const span = (start: string, end: string) => `${formatTimeWithPeriod(start)} – ${formatTimeWithPeriod(end)}`;
const facts = (minutes: number, score: number | null | undefined) =>
  [formatDuration(minutes), isFiniteNumber(score) && score > 0 ? t.value.score(score) : ''].filter(Boolean).join(' · ');
</script>

<template>
  <ModalDialog labelledby="sleep-versions-title" :origin="origin" :max-width="480" @close="emit('close')">
    <div class="sleep-versions">
      <h2 id="sleep-versions-title">{{ t.listTitle }}</h2>
      <ul>
        <li>
          <span><b>{{ span(session.start_time, session.end_time) }}</b><small>{{ facts(session.duration_minutes, session.score) }}</small></span>
          <em>{{ t.current }}</em>
        </li>
        <li v-for="item in items" :key="item.id">
          <span><b>{{ span(item.startTime, item.endTime) }}</b><small>{{ facts(item.durationMinutes, item.score) }}<template v-if="item.latest"> · {{ t.latest }}</template></small></span>
          <button type="button" class="pill-button" :disabled="busy" @click="emit('choose', item.id)">{{ t.use }}</button>
        </li>
      </ul>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <footer><button type="button" class="button button-secondary" @click="emit('close')">{{ t.close }}</button></footer>
    </div>
  </ModalDialog>
</template>

<style scoped>
.sleep-versions { display: grid; gap: 12px; }
.sleep-versions h2, .sleep-versions p { margin: 0; }
.sleep-versions h2 { font-size: var(--fs-xl); }
ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; min-height: 56px; padding: 8px 0; border-bottom: 1px solid var(--mat-line); }
li:last-child { border-bottom: 0; }
li > span { display: grid; gap: 2px; min-width: 0; }
li b { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; font-variant-numeric: tabular-nums; }
li small { color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
li em { flex: none; padding-inline: 14px; color: var(--muted); font-size: var(--fs-sm); font-style: normal; }
li .pill-button { flex: none; }
.error { color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; justify-content: flex-end; }
</style>

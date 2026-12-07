<script setup lang="ts">
/* 已隐藏的小睡：一段一行，「放回」就回到原来的统计里。 */
import ModalDialog from '../ModalDialog.vue';
import { useMessages } from '../../i18n';
import { formatDate, formatTimeWithPeriod } from '../../lib/format';
import type { HiddenSleep } from '../../types';
import { hiddenNapsMessages } from './hiddenNaps.i18n';

defineProps<{ items: HiddenSleep[]; busy: boolean; error: string | null; origin?: HTMLElement | null }>();
const emit = defineEmits<{ close: []; restore: [item: HiddenSleep] }>();
const t = useMessages(hiddenNapsMessages);
</script>

<template>
  <ModalDialog labelledby="hidden-naps-title" :origin="origin" :max-width="460" @close="emit('close')">
    <div class="hidden-naps">
      <h2 id="hidden-naps-title">{{ t.listTitle }}</h2>
      <ul>
        <li v-for="item in items" :key="`${item.sleepId}|${item.napStart ?? ''}`">
          <span><b>{{ formatDate(item.startTime, 'dated') }}</b><small>{{ formatTimeWithPeriod(item.startTime) }} – {{ formatTimeWithPeriod(item.endTime) }}</small></span>
          <button type="button" class="pill-button" :disabled="busy" @click="emit('restore', item)">{{ t.restore }}</button>
        </li>
      </ul>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <footer><button type="button" class="button button-secondary" @click="emit('close')">{{ t.close }}</button></footer>
    </div>
  </ModalDialog>
</template>

<style scoped>
.hidden-naps { display: grid; gap: 12px; }
.hidden-naps h2, .hidden-naps p { margin: 0; }
.hidden-naps h2 { font-size: var(--fs-xl); }
ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; padding: 8px 0; border-bottom: 1px solid var(--mat-line); }
li:last-child { border-bottom: 0; }
li > span { display: grid; gap: 2px; min-width: 0; }
li b { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
li small { color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
li .pill-button { flex: none; }
.error { color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; justify-content: flex-end; }
</style>

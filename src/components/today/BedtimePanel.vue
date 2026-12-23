<script setup lang="ts">
/* 昨晚睡前做了什么：和首页打卡、睡眠页是同一份日志，点一下就存。 */
import { computed, watch } from 'vue';
import MoodRow from '../sleepJournal/MoodRow.vue';
import BedtimeTray from '../sleepJournal/BedtimeTray.vue';
import { useSleepJournalText } from '../sleepJournal/sleepJournal.i18n';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { useSleepJournal } from '../../composables/useSleepJournal';
import type { BedtimeCode, WakeMood } from '../../types/sleepJournal';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const words = useSleepJournalText();
const store = useSleepJournal();
watch(() => props.date, (date) => void store.loadRange(date, date), { immediate: true });
const entry = computed(() => store.entry(props.date));
const behaviors = computed(() => entry.value?.behaviors ?? []);
const mood = computed(() => entry.value?.mood ?? null);
const save = async (tags: BedtimeCode[], next: WakeMood | null) => {
  try { await store.save(props.date, tags, next); emit('saved'); } catch { /* 没存上：下次打开照旧读库里的。 */ }
};
const toggle = (code: BedtimeCode) => save(behaviors.value.includes(code) ? behaviors.value.filter((each) => each !== code) : [...behaviors.value, code], mood.value);
</script>

<template>
  <div class="bedtime-panel" data-reflow-host>
    <PanelHead :title="t.bedtime" :back="t.back" @back="emit('back')" />
    <BedtimeTray :selected="behaviors" @toggle="toggle" />
    <h3>{{ words.moodLabel }}</h3>
    <MoodRow :model-value="mood" :size="38" labeled @update:model-value="(next) => save(behaviors, next)" />
  </div>
</template>

<style scoped>
.bedtime-panel { display: grid; gap: 16px; }
h3 { margin: 4px 0 -6px; color: var(--ink); font-size: var(--fs-md); font-weight: 650; }
</style>

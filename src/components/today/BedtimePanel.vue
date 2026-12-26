<script setup lang="ts">
/* 昨晚：上面醒来感觉，下面睡前做了什么。和首页打卡、睡眠页是同一份日志，点一下就存。 */
import { watch } from 'vue';
import MoodRow from '../sleepJournal/MoodRow.vue';
import BedtimePicker from '../sleepJournal/BedtimePicker.vue';
import { useSleepJournalText } from '../sleepJournal/sleepJournal.i18n';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { useNight } from '../../composables/useNight';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const words = useSleepJournalText();
const { entry, mood, tags, load, setMood, toggle } = useNight(() => props.date);
watch(() => props.date, load, { immediate: true });
/* 点下去和存完各报一次：存之前就关掉日记，概览也知道要重读。 */
watch(entry, (now, before) => { if (now?.source === 'local' && before !== now) emit('saved'); });
</script>

<template>
  <div class="bedtime-panel" data-reflow-host>
    <PanelHead :title="words.lastNight" :back="t.back" @back="emit('back')" />
    <MoodRow :model-value="mood" labeled @update:model-value="setMood" />
    <BedtimePicker :selected="tags" @toggle="toggle" />
  </div>
</template>

<style scoped>
.bedtime-panel { display: grid; gap: 22px; }
</style>

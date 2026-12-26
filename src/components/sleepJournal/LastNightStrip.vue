<script setup lang="ts">
/**
 * 今日一问「昨晚睡得怎么样」展开后、问题上面的一条：昨晚 · 一条心情滑杆 · 睡前做了什么。
 * 点一下就记（和首页打卡、睡眠列表是同一份），记的内容自动接在问题后面一起交给 AI。
 */
import ObjectArt from '../art/ObjectArt.vue';
import { onMounted } from 'vue';
import MoodRow from './MoodRow.vue';
import BedtimePicker from './BedtimePicker.vue';
import { useSleepJournalText } from './sleepJournal.i18n';
import { useNight } from '../../composables/useNight';

const props = defineProps<{ date: string }>();
const t = useSleepJournalText();
const { mood, tags, load, setMood, toggle } = useNight(() => props.date);
onMounted(load);
</script>

<template>
  <div class="last-night" role="group" :aria-label="t.aria">
    <span class="ln-who"><ObjectArt name="night-moon" :size="24" flat />{{ t.lastNight }}</span>
    <MoodRow :model-value="mood" :size="28" @update:model-value="setMood" />
    <BedtimePicker :selected="tags" class="ln-tags" @toggle="toggle" />
  </div>
</template>

<style scoped>
.last-night { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding: 12px 16px 12px 12px; border-radius: 20px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.ln-who { display: inline-flex; align-items: center; gap: 9px; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; white-space: nowrap; }
.ln-who :deep(svg) { box-sizing: content-box; padding: 7px; border-radius: 50%; color: var(--sleep);
  background: color-mix(in srgb, var(--sleep) 16%, transparent); }
.last-night :deep(.mood-slider) { flex: 0 1 300px; }
.ln-tags { flex: 1 1 100%; }
</style>

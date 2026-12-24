<script setup lang="ts">
/** 醒来的心情：难过 → 很好（MoodSlider）。`labeled` 是首页打卡和睡前面板那种宽地方，不给就是紧凑的一条。 */
import { computed } from 'vue';
import { MOODS } from './journalCodes';
import MoodSlider from './MoodSlider.vue';
import { useSleepJournalText } from './sleepJournal.i18n';
import type { WakeMood } from '../../types/sleepJournal';

const props = withDefaults(defineProps<{ modelValue: WakeMood | null; size?: number; labeled?: boolean; disabled?: boolean }>(), { size: 32, labeled: false, disabled: false });
const emit = defineEmits<{ 'update:modelValue': [WakeMood | null] }>();
const t = useSleepJournalText();
const names = computed(() => MOODS.map((mood) => t.value.mood[mood.key]));
const level = computed(() => { const at = MOODS.findIndex((mood) => mood.code === props.modelValue); return at < 0 ? null : at; });
</script>

<template>
  <MoodSlider :model-value="level" :names="names" :label="t.moodLabel" :size="labeled ? 52 : Math.max(36, size)" :compact="!labeled" :disabled="disabled"
    @update:model-value="(at) => emit('update:modelValue', at === null ? null : MOODS[at]!.code)" />
</template>

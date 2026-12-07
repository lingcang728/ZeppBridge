<script setup lang="ts">
/**
 * 「来信」那一排最前面的第一封来信：第一次同步完成后寄的那一封，正面多一枚寄出那天的圆邮戳（作者来信没有邮戳）。
 * 点开和作者来信同一套：翻面、拆火漆、抽信纸。信自己这一块全在这里，外面只管把它放进那一排。
 */
import { ref } from 'vue';
import EnvelopeTile from './EnvelopeTile.vue';
import LetterEnvelope from './LetterEnvelope.vue';
import FirstLetterSheet from './FirstLetterSheet.vue';
import { useFirstLetterText } from './firstLetter.i18n';
import { useLetterText } from './letters.i18n';
import { markFirstSeen } from '../../services/mailStatus';
import type { CustomLetter } from '../../composables/useLetterEnvelope';
import type { FirstLetter } from '../../types/letters';

const props = defineProps<{ id: number; letter: FirstLetter }>();
const t = useFirstLetterText();
const lt = useLetterText();

/* 邮票面值印最早那天的年份，盖写下那天的邮戳。 */
const stamp = () => props.letter.earliest_day.slice(0, 4);
const reading = ref<{ custom: CustomLetter; origin: HTMLElement } | null>(null);
const open = (event: MouseEvent) => {
  markFirstSeen(props.id);
  reading.value = {
    custom: { title: t.value.title, to: lt.value.to, stamp: stamp(), postmark: props.letter.today, sheets: [{ id: String(props.id), label: t.value.title }] },
    origin: event.currentTarget as HTMLElement,
  };
};
</script>

<template>
  <li class="letter-rail-item" data-first-letter>
    <EnvelopeTile :label="t.title" :to="lt.to" :stamp-label="stamp()" :postmark="letter.today" :tilt="0.8" @open="open" />
    <p class="letter-rail-caption">{{ t.title }}</p>
    <LetterEnvelope v-if="reading" :versions="[]" current="" :custom="reading.custom" :origin="reading.origin" @done="reading = null">
      <template #sheet="{ close }"><FirstLetterSheet :letter="letter" :close="close" /></template>
    </LetterEnvelope>
  </li>
</template>

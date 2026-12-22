<script setup lang="ts">
/* 今天的心情：和睡眠打卡同一套小圆脸，从很差到很好。点一张选上，再点取消。存的仍是 1–5。 */
import MoodFace from '../../sleepJournal/MoodFace.vue';
import type { WakeMood } from '../../../types/sleepJournal';

defineProps<{ modelValue: number | null; names: readonly string[]; label: string }>();
defineEmits<{ 'update:modelValue': [number | null] }>();
/** 第 1–5 档各用哪张脸：难过、没精神、困、平静、很好。 */
const FACES: readonly WakeMood[] = ['5', '1', '2', '3', '4'];
</script>

<template>
  <div :class="['day-mood', { picked: modelValue }]" role="radiogroup" :aria-label="label">
    <button v-for="(face, index) in FACES" :key="face" type="button" role="radio" :aria-checked="modelValue === index + 1"
      :aria-label="names[index]" :title="names[index]" :class="{ on: modelValue === index + 1 }"
      @click="$emit('update:modelValue', modelValue === index + 1 ? null : index + 1)">
      <MoodFace :code="face" :size="46" />
    </button>
  </div>
</template>

<style scoped>
.day-mood { display: flex; gap: 10px; }
button { display: grid; padding: 2px; border: 0; border-radius: 50%; background: none; cursor: pointer; }
button :deep(.mood-face) { transition: transform 320ms cubic-bezier(.3, 1.6, .5, 1), filter 260ms ease; }
button:hover :deep(.mood-face) { transform: translateY(-2px) scale(1.06); }
.picked button:not(.on) :deep(.mood-face) { filter: grayscale(.85) opacity(.45); }
button.on :deep(.mood-face) { transform: scale(1.14); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { button :deep(.mood-face) { transition: none; } }
</style>

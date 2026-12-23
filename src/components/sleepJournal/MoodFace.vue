<script setup lang="ts">
/* 心情小圆脸。给 `code` 画那一档；给 `level`（0–4，可以是小数）画两档之间的样子，滑杆拖动时用。 */
import { computed, useId } from 'vue';
import { faceAt, MOODS } from './journalCodes';
import type { WakeMood } from '../../types/sleepJournal';

const props = withDefaults(defineProps<{ code?: WakeMood; level?: number; size?: number }>(), { code: undefined, level: undefined, size: 32 });
const face = computed(() => faceAt(props.level ?? Math.max(0, MOODS.findIndex((mood) => mood.code === props.code))));
const skin = useId();
</script>

<template>
  <svg class="mood-face" :width="size" :height="size" viewBox="0 0 80 80" aria-hidden="true">
    <defs><radialGradient :id="skin" cx=".36" cy=".28" r=".85"><stop :stop-color="face.light" /><stop offset="1" :stop-color="face.base" /></radialGradient></defs>
    <circle cx="40" cy="40" r="38" :fill="`url(#${skin})`" />
    <g fill="#22252b"><ellipse v-for="x in [28, 52]" :key="x" :cx="x" cy="36" :rx="face.eyeRx" :ry="face.eyeRy" /></g>
    <g fill="none" stroke="#22252b" stroke-linecap="round" stroke-width="4"><path :d="face.mouth" /><path d="M21 27.5L31 23M59 27.5L49 23" stroke-width="3.4" :opacity="face.brow" /></g>
  </svg>
</template>

<style scoped>
.mood-face { display: block; flex: none; }
</style>

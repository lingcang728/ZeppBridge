<script setup lang="ts">
/* 今天的心情：五张线条脸，从很差到很好。点一张选上，再点取消。 */
defineProps<{ modelValue: number | null; names: readonly string[]; label: string }>();
defineEmits<{ 'update:modelValue': [number | null] }>();

const FACES = [
  { color: '#6fa3f2', eyes: 'M14 21q2.6 2.6 5.2 0M28.8 21q2.6 2.6 5.2 0', mouth: 'M17 34q7-7 14 0' },
  { color: '#9b82ee', eyes: 'M16.5 20v2.6M31.5 20v2.6', mouth: 'M18 32.5q6-3.5 12 0' },
  { color: '#e9b04b', eyes: 'M16.5 20v2.6M31.5 20v2.6', mouth: 'M18 31.5h12' },
  { color: '#8cc152', eyes: 'M14 21.5q2.6-3.6 5.2 0M28.8 21.5q2.6-3.6 5.2 0', mouth: 'M16.5 29.5q7.5 7 15 0' },
  { color: '#f08a5d', eyes: 'M14 19.5l4 2-4 2M34 19.5l-4 2 4 2', mouth: 'M15.5 28.5h17a8.5 8.5 0 0 1-17 0z' },
] as const;
</script>

<template>
  <div :class="['day-mood', { picked: modelValue }]" role="radiogroup" :aria-label="label">
    <button v-for="(face, index) in FACES" :key="index" type="button" role="radio" :aria-checked="modelValue === index + 1"
      :aria-label="names[index]" :title="names[index]" :class="{ on: modelValue === index + 1 }" :style="{ '--face': face.color }"
      @click="$emit('update:modelValue', modelValue === index + 1 ? null : index + 1)">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20.5" /><path :d="face.eyes" /><path :d="face.mouth" /></svg>
    </button>
  </div>
</template>

<style scoped>
.day-mood { display: flex; gap: 10px; }
button { display: grid; padding: 3px; border: 0; border-radius: 50%; background: none; color: var(--face); cursor: pointer; transition: opacity var(--dur-fast) ease, scale 320ms cubic-bezier(.3, 1.6, .5, 1); }
svg { width: 44px; height: 44px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
circle { fill: color-mix(in srgb, var(--face) 12%, transparent); }
button:hover { scale: 1.06; }
.picked button:not(.on) { opacity: .42; }
button.on { scale: 1.14; }
button.on circle { fill: color-mix(in srgb, var(--face) 32%, transparent); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>

<script setup lang="ts">
/* 「实际吃了」多少：1–100%，拖起来 5% 一格，键盘一次 1%。原生滑块，读屏和方向键都是现成的。 */
import { computed } from 'vue';
import { formatNumber } from '../../../lib/format';

const props = defineProps<{ modelValue: number; label: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
const shown = computed(() => formatNumber(props.modelValue / 100, { style: 'percent' }));
const held = { keyboard: false };
const input = (event: Event) => {
  const value = Number((event.target as HTMLInputElement).value);
  emit('update:modelValue', held.keyboard ? value : Math.max(5, Math.round(value / 5) * 5));
};
</script>

<template>
  <div class="eaten">
    <span class="eaten-label">{{ label }}</span>
    <output class="eaten-value tabular-nums">{{ shown }}</output>
    <input class="eaten-range" type="range" min="1" max="100" step="1" :value="modelValue" :aria-label="label" :aria-valuetext="shown" :style="{ '--at': `${(modelValue - 1) / 99 * 100}%` }"
      @pointerdown="held.keyboard = false" @keydown="held.keyboard = true" @input="input">
  </div>
</template>

<style scoped>
.eaten { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: center; gap: 6px 16px; }
.eaten-label { color: var(--muted); font-size: var(--fs-sm); }
.eaten-value { min-width: 3.2em; color: var(--cap-ink); font-size: 26px; font-weight: 700; line-height: 1.1; }
.eaten-range { width: 100%; height: 28px; margin: 0; background: none; cursor: pointer; appearance: none; }
.eaten-range::-webkit-slider-runnable-track { height: 6px; border-radius: 99px; background: linear-gradient(90deg, var(--accent) var(--at), var(--cap-track) var(--at)); box-shadow: inset 0 0 0 1px var(--mat-line); }
.eaten-range::-webkit-slider-thumb { width: 22px; height: 22px; margin-top: -8px; border: 0; border-radius: 50%; background: var(--slider-knob, #fff); box-shadow: 0 1px 2px rgba(0, 0, 0, .3), 0 3px 8px rgba(0, 0, 0, .25); appearance: none; transition: transform var(--dur-fast) var(--ease-out); }
.eaten-range:active::-webkit-slider-thumb { transform: scale(1.14); }
.eaten-range::-moz-range-track { height: 6px; border-radius: 99px; background: linear-gradient(90deg, var(--accent) var(--at), var(--cap-track) var(--at)); }
.eaten-range::-moz-range-thumb { width: 22px; height: 22px; border: 0; border-radius: 50%; background: var(--slider-knob, #fff); }
.eaten-range:focus-visible { outline: none; }
.eaten-range:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (max-width: 560px) { .eaten { grid-template-columns: 1fr auto; } .eaten-range { grid-column: 1 / -1; } }
</style>

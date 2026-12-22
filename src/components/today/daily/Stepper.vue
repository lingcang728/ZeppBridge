<script setup lang="ts">
/* 减、数字、加：一格一格调的小控件（半衰期、饮水目标）。 */
import Icon from '../../Icon.vue';

const props = defineProps<{ modelValue: number; min: number; max: number; step: number; text: string; label: string; less: string; more: string }>();
const emit = defineEmits<{ 'update:modelValue': [number] }>();
const move = (direction: number) => emit('update:modelValue', Math.min(props.max, Math.max(props.min, Math.round((props.modelValue + direction * props.step) * 100) / 100)));
</script>

<template>
  <span class="stepper" role="group" :aria-label="label">
    <span class="name">{{ label }}</span>
    <button type="button" :aria-label="less" :disabled="modelValue <= min" @click="move(-1)"><i /></button>
    <output>{{ text }}</output>
    <button type="button" :aria-label="more" :disabled="modelValue >= max" @click="move(1)"><Icon name="plus" :size="14" /></button>
  </span>
</template>

<style scoped>
.stepper { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-sm); }
output { min-width: 4.6em; color: var(--ink); font-variant-numeric: tabular-nums; font-weight: 650; text-align: center; white-space: nowrap; }
button { display: grid; width: 28px; height: 28px; place-items: center; border: 0; border-radius: 50%; background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); cursor: pointer; }
button i { width: 11px; height: 2px; border-radius: 1px; background: currentColor; }
button:disabled { opacity: .35; cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
</style>

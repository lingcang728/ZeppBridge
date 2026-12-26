<script setup lang="ts">
/* 时间的一行：和 DateRows 同一种样子——左边名字、右边胶囊里的值，点开从下面长出时、分两列滚轮
 * （WheelColumn，和日期滚轮同一个凹槽）。值是本地 HH:MM。 */
import { ref, useId } from 'vue';
import TimeWheels from './TimeWheels.vue';

defineProps<{ modelValue: string; label: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const id = useId();
const open = ref(false);
</script>

<template>
  <div class="time-row">
    <button type="button" class="time-heading" :aria-expanded="open" :aria-controls="id" @click="open = !open">
      <span>{{ label }}</span>
      <span class="time-value">{{ modelValue }}</span>
    </button>
    <div :id="id" :class="['time-expansion', { expanded: open }]" :inert="!open || undefined" :aria-hidden="!open">
      <div class="time-clip"><div class="time-content">
        <TimeWheels :model-value="modelValue" :label="label" @update:model-value="emit('update:modelValue', $event)" />
      </div></div>
    </div>
  </div>
</template>

<style scoped>
.time-row { min-width: 0; width: 100%; }
.time-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 9px 0; border: 0; background: none; color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; }
.time-value { border-radius: 99px; padding: 7px 12px; background: var(--cap-track); font-variant-numeric: tabular-nums; }
.time-expansion { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 420ms cubic-bezier(.4, .6, .2, 1); }
.time-expansion.expanded { grid-template-rows: 1fr; }
.time-clip { overflow: hidden; min-height: 0; min-width: 0; }
.time-content { padding: 6px 0 12px; }
@media (prefers-reduced-motion: reduce) { .time-expansion { transition: none; } }
</style>

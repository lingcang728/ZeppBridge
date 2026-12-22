<script setup lang="ts">
/* 时间的一行：和 DateRows 同一种样子——左边名字、右边胶囊里的值，点开从下面长出时、分两列滚轮
 * （WheelColumn，和日期滚轮同一个凹槽）。值是本地 HH:MM。 */
import { computed, ref, useId } from 'vue';
import WheelColumn from './WheelColumn.vue';
import { defineMessages, useMessages } from '../i18n';

const props = defineProps<{ modelValue: string; label: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const t = useMessages(defineMessages(
  { hour: '时', minute: '分' },
  { hour: 'Hour', minute: 'Minute' },
  { hour: 'Hora', minute: 'Minuto' },
  'components/TimeRow',
));
const id = useId();
const open = ref(false);
const pad = (value: number) => String(value).padStart(2, '0');
const parts = computed(() => {
  const [h, m] = props.modelValue.split(':').map(Number);
  return { h: Number.isFinite(h) ? h! : 0, m: Number.isFinite(m) ? m! : 0 };
});
const hours = Array.from({ length: 24 }, (_, value) => ({ value, label: pad(value) }));
const minutes = Array.from({ length: 60 }, (_, value) => ({ value, label: pad(value) }));
const set = (patch: Partial<{ h: number; m: number }>) => {
  const next = { ...parts.value, ...patch };
  emit('update:modelValue', `${pad(next.h)}:${pad(next.m)}`);
};
</script>

<template>
  <div class="time-row">
    <button type="button" class="time-heading" :aria-expanded="open" :aria-controls="id" @click="open = !open">
      <span>{{ label }}</span>
      <span class="time-value">{{ pad(parts.h) }}:{{ pad(parts.m) }}</span>
    </button>
    <div :id="id" :class="['time-expansion', { expanded: open }]" :inert="!open || undefined" :aria-hidden="!open">
      <div class="time-clip"><div class="time-content">
        <div class="time-wheels" role="group" :aria-label="label">
          <WheelColumn :items="hours" :model-value="parts.h" :label="t.hour" @update:model-value="set({ h: $event })" />
          <WheelColumn :items="minutes" :model-value="parts.m" :label="t.minute" @update:model-value="set({ m: $event })" />
        </div>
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
.time-wheels { display: flex; gap: 2px; padding: 3px; border-radius: 22px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.time-wheels > * { flex: 1 1 0; min-width: 68px; }
@media (prefers-reduced-motion: reduce) { .time-expansion { transition: none; } }
</style>

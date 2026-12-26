<script setup lang="ts">
/* 时、分两列滚轮，值是本地 HH:MM。 */
import { computed } from 'vue';
import WheelColumn from './WheelColumn.vue';
import { defineMessages, useMessages } from '../i18n';

const props = defineProps<{ modelValue: string; label: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const t = useMessages(defineMessages(
  { hour: '时', minute: '分' },
  { hour: 'Hour', minute: 'Minute' },
  { hour: 'Hora', minute: 'Minuto' },
  'components/TimeWheels',
));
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
  <div class="time-wheels" role="group" :aria-label="label">
    <WheelColumn :items="hours" :model-value="parts.h" :label="t.hour" @update:model-value="set({ h: $event })" />
    <WheelColumn :items="minutes" :model-value="parts.m" :label="t.minute" @update:model-value="set({ m: $event })" />
  </div>
</template>

<style scoped>
.time-wheels { display: flex; gap: 2px; padding: 3px; border-radius: 22px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.time-wheels > * { flex: 1 1 0; min-width: 68px; }
</style>

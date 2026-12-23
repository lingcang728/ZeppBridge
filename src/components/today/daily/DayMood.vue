<script setup lang="ts">
/* 今天的心情：和睡眠打卡同一条滑杆，从很差到很好。存的是 1–5。 */
import MoodSlider from '../../sleepJournal/MoodSlider.vue';

defineProps<{ modelValue: number | null; names: readonly string[]; label: string }>();
defineEmits<{ 'update:modelValue': [number | null] }>();
</script>

<template>
  <MoodSlider :model-value="modelValue ? modelValue - 1 : null" :names="names" :label="label" :size="60" asked
    @update:model-value="(at) => $emit('update:modelValue', at === null ? null : at + 1)" />
</template>

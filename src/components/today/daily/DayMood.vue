<script setup lang="ts">
/* 今天的心情：平时一张脸挨着备注框，按住往右拖才伸出轨道。存的是 1–5。 */
import MoodSlider from '../../sleepJournal/MoodSlider.vue';

defineProps<{ modelValue: number | null; names: readonly string[]; label: string }>();
defineEmits<{ 'update:modelValue': [number | null] }>();
</script>

<template>
  <MoodSlider :model-value="modelValue ? modelValue - 1 : null" :names="names" :label="label" :size="50"
    @update:model-value="(at) => $emit('update:modelValue', at === null ? null : at + 1)"><slot /></MoodSlider>
</template>

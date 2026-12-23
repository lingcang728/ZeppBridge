<script setup lang="ts">
/* 标题行右边的「撤销」/「复原」：没有可退的一步时淡掉，但位置留着。 */
import Icon from '../../Icon.vue';

defineProps<{ label: string; show: boolean; busy?: boolean }>();
defineEmits<{ undo: [] }>();
</script>

<template>
  <button type="button" :class="['pill-button undo', { show }]" :disabled="!show || busy" @click="$emit('undo')"><Icon name="undo" :size="16" />{{ label }}</button>
</template>

<style scoped>
.undo { min-height: 38px; opacity: 0; transition: opacity 220ms ease, scale var(--dur-fast) var(--ease-out); }
.undo.show { opacity: 1; }
.undo:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>

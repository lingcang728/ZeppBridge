<script setup lang="ts">
/* 录入面板的标题行：返回 + 标题，右边放一两个控件。 */
import Icon from '../../Icon.vue';
import { PANEL_TITLE_ID } from '../panelTitle';

defineProps<{ title: string; back: string }>();
defineEmits<{ back: [] }>();
</script>

<template>
  <header class="panel-head-row">
    <button type="button" class="panel-back" :aria-label="back" :title="back" @click="$emit('back')"><Icon name="arrow-left" :size="20" /></button>
    <h2 :id="PANEL_TITLE_ID">{{ title }}</h2>
    <slot />
  </header>
</template>

<style scoped>
.panel-head-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-height: 40px; }
h2 { flex: 1; min-width: 0; margin: 0; color: var(--ink); font-size: var(--fs-xl); font-weight: 750; }
.panel-back { display: grid; width: 38px; height: 38px; flex: none; place-items: center; border: 0; border-radius: 50%; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--ink); cursor: pointer; }
.panel-back:hover { background: var(--surface-hover); }
.panel-back:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
</style>

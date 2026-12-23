<script setup lang="ts">
/* 收起来的卡留在标题旁的小胶囊。没收起时藏着但占位：卡缩过来的那一下要先量到终点。 */
import { ref } from 'vue';
import Icon, { type IconName } from '../Icon.vue';

defineProps<{ icon: IconName; label: string; title: string; shown: boolean }>();
defineEmits<{ restore: [] }>();
const el = ref<HTMLButtonElement | null>(null);
defineExpose({ el });
</script>

<template>
  <button ref="el" type="button" :class="['mini-chip', { hidden: !shown }]" :aria-label="title" :title="title"
    :aria-hidden="!shown || undefined" :tabindex="shown ? undefined : -1" @click="shown && $emit('restore')">
    <span class="chip-glyph" aria-hidden="true"><Icon :name="icon" :size="12" /></span>
    <span class="chip-label">{{ label }}</span>
  </button>
</template>

<style scoped>
.mini-chip { display: inline-flex; min-width: 0; max-width: 100%; align-items: center; gap: 7px; height: 32px; padding: 0 13px 0 7px; border: 0; border-radius: 999px;
  background: var(--mat-raised); box-shadow: var(--mat-raised-rim, inset 0 0 0 1px var(--mat-line)), 0 8px 18px -12px rgb(var(--drop) / calc(.6 * var(--drop-k)));
  color: var(--ink); font: 650 var(--fs-xs) var(--font-sans); white-space: nowrap; cursor: pointer; transition: scale 200ms cubic-bezier(.3, 1.3, .5, 1); }
.mini-chip.hidden { visibility: hidden; pointer-events: none; }
.mini-chip:hover { scale: 1.04; }
.mini-chip:active { scale: .96; }
.mini-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.chip-label { overflow: hidden; text-overflow: ellipsis; }
.chip-glyph { display: grid; flex: none; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--accent); }
</style>

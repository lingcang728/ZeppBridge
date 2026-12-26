<script setup lang="ts">
/* 任务卡右边的一枚圆钮：浅底、双色图标。图形取自 Lucide（ISC，见 NOTICE），主体再铺一层淡色。 */
import { computed } from 'vue';

const GLYPHS = {
  pin: { body: 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z', line: 'M12 17v5' },
  rename: { body: 'M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z', line: 'm15 5 4 4' },
  history: { body: 'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9z', line: 'M12 7v5l3.5 2', bare: true, edge: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5' },
  share: { body: 'M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6z', line: 'M12 15V3M7.5 7.5 12 3l4.5 4.5', bare: true, edge: 'M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6' },
  trash: { body: 'M5 6v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6z', line: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6' },
} as const;

const props = defineProps<{ glyph: keyof typeof GLYPHS; label: string; on?: boolean; danger?: boolean }>();
const shape = computed(() => GLYPHS[props.glyph] as { body: string; line: string; bare?: boolean; edge?: string });
</script>

<template>
  <button type="button" :class="['task-act', { on, danger }]" :title="label" :aria-label="label">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path class="body" :d="shape.body" :stroke="shape.bare ? 'none' : undefined" />
      <path v-if="shape.edge" :d="shape.edge" />
      <path :d="shape.line" />
    </svg>
  </button>
</template>

<style scoped>
.task-act { display: grid; width: 44px; height: 44px; place-items: center; padding: 0; border: 0; border-radius: 50%; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink-soft, var(--ink)); cursor: pointer; transition: background-color 180ms ease, color 180ms ease, scale 180ms ease; }
.body { fill: currentColor; fill-opacity: .2; }
.task-act:hover { background: color-mix(in srgb, var(--ink) 14%, transparent); }
.task-act:active { scale: .94; }
.task-act.on { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
.task-act.on .body { fill-opacity: .55; }
.task-act.danger:hover { background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); }
@media (prefers-reduced-motion: reduce) { .task-act { transition: none; } }
</style>

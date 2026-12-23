<script setup lang="ts">
withDefaults(defineProps<{ height?: string; /** 列表里的一行：左边一块、右边两条，不带框（列表本身已经是一张卡）。 */ row?: boolean }>(), { height: '168px', row: false });
</script>

<template>
  <div v-if="row" class="skeleton-row" aria-hidden="true"><i></i><span></span><span></span></div>
  <div v-else class="skeleton-block" :style="{ minHeight: height }" aria-hidden="true"></div>
</template>

<style scoped>
.skeleton-block {
  border: 1px solid var(--mat-line);
  border-radius: var(--radius-md);
  background: linear-gradient(100deg, var(--surface) 30%, var(--surface-raised) 45%, var(--surface) 60%);
  background-size: 240% 100%;
  animation: shimmer 1.6s ease-in-out infinite;
}
.skeleton-row { display: grid; grid-template-columns: 48px minmax(0, 1fr); grid-template-rows: 1fr 1fr; align-items: center; gap: 8px 16px; min-height: 72px; box-sizing: border-box; padding: 10px 12px; }
.skeleton-row i { grid-row: 1 / -1; height: 48px; border-radius: 30%; }
.skeleton-row span { align-self: end; width: 132px; height: 13px; border-radius: 6px; }
.skeleton-row span:last-child { align-self: start; width: 208px; max-width: 80%; }
.skeleton-row :is(i, span) { background: color-mix(in srgb, var(--ink) 8%, transparent); animation: pulse 1.6s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .45; } }
@keyframes shimmer { to { background-position: -120% 0; } }
@media (prefers-reduced-motion: reduce) {
  .skeleton-block, .skeleton-row :is(i, span) { animation: none; }
}
</style>

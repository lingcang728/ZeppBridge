<script setup lang="ts">
/* 月档的一格（AlbumGrid.vue）。内容由列表页的 #tile 插槽给，这里直接拿它来画。 */
import { type VNodeChild } from 'vue';
import { RouterLink } from 'vue-router';
import type { AlbumTile } from '../../lib/album/album';
import { armPageMorph } from '../../composables/usePageMorph';

const props = defineProps<{ tile: AlbumTile; body: (props: { tile: AlbumTile }) => unknown }>();
const Body = () => props.body({ tile: props.tile }) as VNodeChild;

/* 点月档的一格：详情页从这一格长出来，返回时缩回这一格（不然小格子会退到整个月份那块板上）。 */
const arm = (event: Event) => {
  const el = event.currentTarget as HTMLElement;
  const href = el.getAttribute('href');
  if (href) armPageMorph(el, href, { anySize: true });
};
const onKeyArm = (event: KeyboardEvent) => { if (event.key === 'Enter') arm(event); };
</script>

<template>
  <RouterLink :to="tile.to" class="tile" data-album-item
    :data-album-id="tile.id" :data-album-day="tile.day" :aria-label="tile.label" :title="tile.label" @pointerdown="arm" @keydown="onKeyArm">
    <Body />
  </RouterLink>
</template>

<style scoped>
.tile {
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 4px;
  aspect-ratio: 1;
  min-width: 0;
  padding: 12px;
  overflow: hidden;
  container-type: inline-size;
  border-radius: 16px;
  background: color-mix(in srgb, var(--ink) 4%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 5%, transparent);
  color: inherit;
  text-decoration: none;
  transition: translate var(--dur-base) var(--ease-out), background var(--dur-fast) ease;
}
.tile:hover { translate: 0 -2px; background: color-mix(in srgb, var(--ink) 7%, transparent); }
.tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .tile { transition: none; } }
</style>

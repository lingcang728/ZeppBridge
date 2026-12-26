<script setup lang="ts">
/* 列表页（睡眠、运动）的一行：左边一枚标记，名字和时间，中间是读数，右边可以放一张小图。
   行直接排在同一张卡上，用细线分开，不再一行套一张小卡。
   手机宽度下读数换到名字下面一行，不和名字抢宽度。 */
import { RouterLink } from 'vue-router';
import Icon from './Icon.vue';
import type { HealthCategory } from '../lib/format';

defineProps<{
  to?: object | string;
  category: HealthCategory;
  title: string;
  /** 名字下面那行小字：什么时候，必要时带上来源。 */
  detail: string;
}>();
</script>

<template>
  <component :is="to ? RouterLink : 'div'" :class="['record-row', `tone-${category}`, { 'has-figure': $slots.figure }]" :to="to">
    <span class="record-mark"><slot name="mark" /></span>
    <span class="record-main"><strong>{{ title }}</strong><span class="record-detail">{{ detail }}</span></span>
    <span class="record-aside"><slot name="aside" /></span>
    <span v-if="$slots.figure" class="record-figure"><slot name="figure" /></span>
    <Icon v-if="to" name="chevron-right" :size="16" class="record-go" />
  </component>
</template>

<style scoped>
.record-row {
  position: relative;
  display: grid;
  min-width: 0;
  min-height: 72px;
  box-sizing: border-box;
  grid-template-columns: var(--record-mark, 48px) var(--record-main, minmax(0, 1fr)) var(--record-aside, minmax(0, 1.4fr)) auto auto;
  align-items: center;
  gap: 4px 16px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  color: inherit;
  text-decoration: none;
  transition: background var(--dur-fast) ease;
}
.record-row:is(a):hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.record-row:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.record-mark { display: grid; place-items: center; }
.record-main { display: grid; min-width: 0; gap: 2px; }
.record-main strong { overflow: hidden; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.record-detail { overflow: hidden; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
.record-aside { display: grid; min-width: 0; }
.record-go { grid-column: -2; color: var(--subtle); }

@media (max-width: 640px) {
  .record-row { grid-template-columns: var(--record-mark, 48px) minmax(0, 1fr); gap: 4px 14px; padding: 12px 6px; }
  .record-row.has-figure { grid-template-columns: var(--record-mark, 48px) minmax(0, 1fr) auto; }
  .record-mark { grid-row: 1 / span 2; align-self: start; }
  .record-main { grid-column: 2; }
  .record-main strong { overflow: visible; white-space: normal; overflow-wrap: anywhere; }
  /* 小图只占名字那一行：读数横着铺满，三个数不折行。 */
  .record-aside { grid-row: 2; grid-column: 2 / -1; }
  .record-figure { grid-row: 1; grid-column: 3; }
  .record-go { display: none; }
}
</style>

<script setup lang="ts">
/* 信匣「来信」最前面的一叠牌：看过的年度回顾，一年一叠，点开重看。大小和旁边的信封一样。 */
import { RouterLink } from 'vue-router';
import RecapBack from './RecapBack.vue';
import { recapMessages } from './recap.i18n';
import { useMessages } from '../../i18n';
import { lookOf } from '../../lib/recap/palette';

defineProps<{ year: number }>();
const t = useMessages(recapMessages);
const STACK = [lookOf('places'), lookOf('records'), lookOf('cover')];
</script>

<template>
  <li class="letter-rail-item">
    <RouterLink class="recap-tile" data-morph-card :to="{ path: '/recap', query: { year: String(year) } }" :aria-label="t.title(year)" draggable="false">
      <i v-for="look in STACK" :key="look.art"><RecapBack :look="look" /></i>
    </RouterLink>
    <p class="letter-rail-caption">{{ t.title(year) }}</p>
  </li>
</template>

<style scoped>
.recap-tile { position: relative; display: block; width: 236px; height: 188px; border-radius: 14px; }
.recap-tile i { position: absolute; top: 14px; left: 54px; overflow: hidden; width: 128px; height: 160px; border-radius: 10px; box-shadow: 0 0 0 1px rgba(255, 255, 255, .12), 0 10px 22px -8px rgba(0, 0, 0, .55); transition: transform 320ms cubic-bezier(.3, .7, .3, 1); }
.recap-tile i:nth-child(1) { transform: translateX(-38px) rotate(-9deg); }
.recap-tile i:nth-child(3) { transform: translateX(38px) rotate(9deg); }
.recap-tile:hover i:nth-child(1) { transform: translateX(-46px) rotate(-13deg); }
.recap-tile:hover i:nth-child(3) { transform: translateX(46px) rotate(13deg); }
.recap-tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 6px; }
@media (max-width: 600px) { .recap-tile { height: 163px; } .recap-tile i { top: 6px; width: 120px; height: 150px; } }
@media (prefers-reduced-motion: reduce) { .recap-tile i { transition: none; } }
</style>

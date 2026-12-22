<script setup lang="ts">
/* 「长期」第一张：年龄魔方的小样，点开就是那一页。 */
import { onActivated, ref } from 'vue';
import { RouterLink } from 'vue-router';
import GlyphTile from '../GlyphTile.vue';
import MiniAgeCube from '../ageCube/MiniAgeCube.vue';
import { useAgeCubeText } from '../ageCube/ageCube.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { isDesktop } from '../../lib/bridge';
import { pageQuery } from '../../lib/pageQueries';
import { cached, peek } from '../../lib/readCache';
import type { BodyAgeOverview } from '../../types/bodyAge';

const t = useAgeCubeText();
const overview = ref<BodyAgeOverview | null>(isDesktop() ? peek(pageQuery.bodyAge())?.value ?? null : null);
const load = async () => {
  if (!isDesktop()) return;
  try { overview.value = await cached(pageQuery.bodyAge()); } catch { /* 读不到就留着灰魔方，点进去那一页会说原因。 */ }
};
void load();
onActivated(load);
useRevisionReload(load);
</script>

<template>
  <RouterLink class="age-cube-card tone-card" to="/age-cube" data-morph-card :aria-label="t.title">
    <span class="head"><strong>{{ t.title }}</strong><small v-if="overview?.paused">{{ t.paused[overview.paused] }}</small><GlyphTile name="chevron-right" :size="16" /></span>
    <MiniAgeCube :report="overview?.report ?? null" :size="148" />
  </RouterLink>
</template>

<style scoped>
.age-cube-card { --tone: var(--sleep); display: grid; grid-template-rows: auto 1fr; gap: 10px; min-height: 200px; max-height: 280px; padding: 16px 18px 18px; color: inherit; text-decoration: none; transition: translate var(--dur-base) var(--ease-out); }
.age-cube-card:hover { translate: 0 -2px; }
.age-cube-card:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.head { display: flex; align-items: center; gap: 10px; }
.head strong { flex: 1; min-width: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.head small { color: var(--muted); font-size: var(--fs-xs); text-align: end; }
.age-cube-card :deep(.mini-age-cube) { align-self: center; justify-self: center; }
</style>

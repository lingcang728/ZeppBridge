<script setup lang="ts">
/* 「长期」第一张：估算年龄和从实际走到估算的尺子，点开就是那一页。底色跟着结果走：更年轻是绿，更大是橙。 */
import { computed, onActivated, ref } from 'vue';
import { RouterLink } from 'vue-router';
import GlyphTile from '../GlyphTile.vue';
import AgeBrief from '../bodyAge/AgeBrief.vue';
import { shownAges } from '../bodyAge/ageNumbers';
import { resultTone } from '../bodyAge/factors';
import { resultState } from '../bodyAge/played';
import { useBodyAgeText } from '../bodyAge/bodyAge.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { isDesktop } from '../../lib/bridge';
import { pageQuery } from '../../lib/pageQueries';
import { cached, peek } from '../../lib/readCache';
import type { BodyAgeOverview } from '../../types/bodyAge';

const t = useBodyAgeText();
const overview = ref<BodyAgeOverview | null>(isDesktop() ? peek(pageQuery.bodyAge())?.value ?? null : null);
const load = async () => {
  if (!isDesktop()) return;
  try { overview.value = await cached(pageQuery.bodyAge()); } catch { /* 读不到就停在「–」，点进去那一页会说原因。 */ }
};
const report = computed(() => overview.value?.report ?? null);
const open = computed(() => report.value?.status === 'ready' && resultState(report.value) !== 'first');
const tone = computed(() => resultTone(open.value ? shownAges(report.value)?.difference ?? null : null));
void load();
onActivated(load);
useRevisionReload(load);
</script>

<template>
  <RouterLink class="body-age-card tone-card" :style="{ '--tone': tone }" to="/body-age" data-morph-card :aria-label="t.title">
    <span class="head"><strong>{{ t.title }}</strong><small v-if="overview?.paused">{{ t.paused[overview.paused] }}</small><GlyphTile name="chevron-right" :size="16" /></span>
    <AgeBrief :report="report" :open="open" />
  </RouterLink>
</template>

<style scoped>
.body-age-card { display: grid; grid-template-rows: auto 1fr; gap: 14px; min-height: calc(210px + var(--grow, 0px)); padding: 16px 18px 18px; color: inherit; text-decoration: none; transition: translate var(--dur-base) var(--ease-out); }
.body-age-card:hover { translate: 0 -2px; }
.body-age-card:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.head { display: flex; align-items: center; gap: 10px; }
.head strong { flex: 1; min-width: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.head small { color: var(--muted); font-size: var(--fs-xs); text-align: end; }
.body-age-card :deep(.age-brief) { align-content: space-between; }
</style>

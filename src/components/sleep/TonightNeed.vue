<script setup lang="ts">
/* 今晚需睡多久：平时睡多久 + 这周欠下的 + 今天练得重。只在最近一晚的详情里出现；晚数不够就不出现。 */
import { computed, ref } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import DurationText from '../DurationText.vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { backend, isDesktop } from '../../lib/bridge';
import { formatDuration } from '../../lib/format';
import type { SleepNeed } from '../../types/dailyLog';

const t = useDailyText();
const need = ref<SleepNeed | null>(null);
const load = async () => {
  if (!isDesktop()) return;
  try { need.value = await backend.sleepNeed(); } catch { need.value = null; }
};
void load();
useRevisionReload(load);
const parts = computed(() => (need.value ? [
  { key: 'base', label: t.value.needBase, minutes: need.value.baseline_minutes ?? 0, plus: false },
  { key: 'debt', label: t.value.needDebt, minutes: need.value.debt_minutes ?? 0, plus: true },
  { key: 'load', label: t.value.needLoad, minutes: need.value.load_minutes ?? 0, plus: true },
].filter((part) => part.minutes > 0) : []));
</script>

<template>
  <section v-if="need?.total_minutes" class="tonight tone-card" aria-labelledby="tonight-title">
    <div class="total"><h2 id="tonight-title">{{ t.needTitle }}<small>{{ t.needRough }}</small></h2><strong><DurationText :minutes="need.total_minutes" /></strong></div>
    <ObjectArt class="moon" name="night-moon" :size="64" />
    <!-- 一条线按分钟分段：平时那一段最长，欠下的、练得重的接在后面。 -->
    <div class="split" aria-hidden="true"><i v-for="part in parts" :key="part.key" :class="part.key" :style="{ flexGrow: part.minutes }" /></div>
    <dl>
      <div v-for="part in parts" :key="part.key"><dt><i :class="part.key" aria-hidden="true" />{{ part.label }}</dt><dd>{{ part.plus ? '+' : '' }}{{ formatDuration(part.minutes) }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.tonight { --tone: var(--sleep); display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: space-between; gap: 10px 14px; padding: 16px 20px; }
h2 { margin: 0; color: var(--muted); font-size: var(--fs-sm); font-weight: 400; }
h2 small { margin-left: 8px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 500; }
.total { align-self: center; min-width: 0; }
.total strong { color: var(--ink); font-size: 30px; font-weight: 650; line-height: 1.2; }
.split { display: flex; grid-column: 1 / -1; gap: 3px; height: 8px; }
.split i { flex-basis: 8px; min-width: 8px; border-radius: 999px; }
.base { background: var(--sleep-light); }
.debt { background: var(--sleep-deep); }
.load { background: var(--sleep-rem); }
dl { display: flex; grid-column: 1 / -1; flex-wrap: wrap; gap: 8px 22px; margin: 0; }
dl div { display: grid; }
dt { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-xs); }
dt i { flex: none; width: 6px; height: 6px; border-radius: 999px; }
dd { margin: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; }
</style>

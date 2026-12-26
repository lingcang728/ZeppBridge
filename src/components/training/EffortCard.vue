<script setup lang="ts">
/* 训练页「负荷」卡的左半：最近两周每天练了多重，和自己近 90 天比（100% 是你近来最重的那几天）。算法在后端 insight/effort.rs。 */
import { computed, ref, shallowRef, watch } from 'vue';
import InfoNote from '../InfoNote.vue';
import RollDigits from '../RollDigits.vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend, isDesktop } from '../../lib/bridge';
import { formatDate, formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { EffortReport } from '../../types/dailyLog';

const t = useDailyText();
const report = shallowRef<EffortReport | null>(null);
const load = async () => {
  if (!isDesktop()) return;
  try { report.value = await backend.effortReport(); } catch { report.value = null; }
};
void load();
useRevisionReload(load);

const ready = computed(() => Boolean(report.value?.days.some((day) => day.percent !== null)));
/* 没练过、也没有心率可算的人不占位置；练过但天数不够的说还差几天。 */
const shown = computed(() => Boolean(report.value && !report.value.no_heart_rate_basis && report.value.training_days));
/* 指着 / 用方向键走到哪天，右上角的大数字就是哪天；离开回到最近一天。 */
const picked = ref<number | null>(null);
const at = computed(() => picked.value ?? (report.value?.days.length ?? 1) - 1);
const day = computed(() => report.value?.days[at.value] ?? null);
/* 没有读数的那天数字不动、只变灰：横扫过去时不在「—」和数字之间来回闪。 */
const kept = ref('0%');
const said = computed(() => (day.value?.percent == null ? kept.value : `${formatNumber(day.value.percent)}%`));
watch(said, (now) => { kept.value = now; });
const list = ref<HTMLElement | null>(null);
const hover = (event: PointerEvent) => {
  const item = (event.target as Element).closest('li');
  if (item) picked.value = [...list.value!.children].indexOf(item);
};
const step = (event: KeyboardEvent) => {
  const last = (report.value?.days.length ?? 1) - 1;
  const to = ({ ArrowLeft: at.value - 1, ArrowRight: at.value + 1, Home: 0, End: last } as Record<string, number>)[event.key];
  if (to === undefined) return;
  event.preventDefault();
  picked.value = Math.min(last, Math.max(0, to));
};
</script>

<template>
  <section v-if="shown && report" class="effort" :style="{ '--tone': metricColor('training_load') }" aria-labelledby="effort-title">
    <header>
      <h3 id="effort-title">{{ t.effort }}<InfoNote v-if="ready" :label="t.effort" :what="t.effortWhat" :how="t.effortFrom" trust="computed" /></h3>
      <p v-if="ready && day"><b :class="{ none: day.percent === null }"><RollDigits :value="said" /></b><small>{{ day.date === dayKey() ? t.today : formatDate(day.date, 'auto') }}</small></p>
      <small v-else>{{ t.effortNeed(report.training_days, report.needed_days) }}</small>
    </header>
    <ol v-if="ready" ref="list" tabindex="0" :aria-label="t.effort" @pointerover="hover" @pointerdown="hover" @pointerleave="picked = null" @keydown="step" @blur="picked = null">
      <li v-for="(item, index) in report.days" :key="item.date" :class="{ on: index === at }">
        <span aria-hidden="true"><i :style="{ height: `${item.percent ?? 0}%` }" /></span>
        <small aria-hidden="true">{{ Number(item.date.slice(8)) }}</small>
        <span class="sr-only">{{ formatDate(item.date, 'auto') }} {{ item.percent === null ? '—' : `${formatNumber(item.percent)}%` }}</span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.effort { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
header { display: grid; gap: 4px; }
h3 { margin: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 700; line-height: 1.3; }
small { color: var(--muted); font-size: var(--fs-xs); }
header small { font-size: var(--fs-sm); }
/* 数字那一格宽度固定，位数变了右边的日期不跟着左右挪。 */
header b { min-width: 3.6ch; transition: opacity 220ms ease; }
header b.none { opacity: .28; }
header p { display: flex; align-items: baseline; gap: 8px; margin: 0; white-space: nowrap; }
header b { color: var(--ink); font-family: var(--font-num); font-size: 32px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.12; }
ol { display: grid; flex: 1; grid-template-columns: repeat(14, minmax(0, 1fr)); border-radius: 12px; margin: 0; padding: 0; list-style: none; }
ol:focus-visible { outline: 2px solid var(--focus); outline-offset: 4px; }
/* 列与列之间不留空：指针横扫过去每天都接得上。 */
li { position: relative; display: grid; grid-template-rows: minmax(0, 1fr) auto; justify-items: center; gap: 6px; min-width: 0; padding-inline: 4px; }
li > span:first-child { display: flex; align-items: end; width: 100%; max-width: 14px; min-height: 120px; }
li i { width: 100%; border-radius: 7px; background: var(--tone); opacity: .5; transition: opacity 180ms ease; }
li.on i { opacity: 1; }
li small { transition: color 180ms ease; }
li.on small { color: var(--ink); }
@media (max-width: 720px) { li { padding-inline: 2px; } }
</style>

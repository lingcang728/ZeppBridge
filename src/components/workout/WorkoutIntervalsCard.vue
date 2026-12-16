<script setup lang="ts">
/**
 * 「快段与恢复」卡：间歇课里每个快段一根柱，柱高 = 这段用时，柱顶写配速，柱底写分钟和平均心率；
 * 两根柱之间的小牌是这段之后的恢复——心率从段内最高回落了多少。
 * 快段怎么认、回落怎么算都在 core::workout_intervals，详情页、同课程对比、问 AI 读同一份。
 *
 * 版面是 2n+1 列：第 i 个快段占 2i+1、2i+2 两列，它之后的恢复占 2i+2、2i+3 两列，正好落在两根柱之间。
 */
import { computed } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import type { IntervalSummary } from '../../types';
import { formatPaceSeconds } from '../../lib/metricSeries';
import { useSegmentsText } from './segments.i18n';

const props = defineProps<{ intervals: IntervalSummary }>();
const t = useSegmentsText();

const minutes = (ms: number) => {
  const value = ms / 60000;
  return value >= 10 || Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1);
};
const reps = computed(() => {
  const list = props.intervals.reps;
  const longest = Math.max(...list.map((rep) => rep.moving_ms), 1);
  return list.map((rep, index) => ({
    key: rep.lap_index,
    column: `${index * 2 + 1} / span 2`,
    recoveryColumn: `${index * 2 + 2} / span 2`,
    pace: formatPaceSeconds(rep.pace_s_per_km),
    height: `${Math.max(12, (rep.moving_ms / longest) * 100)}%`,
    caption: [t.value.repMinutes(minutes(rep.moving_ms)), rep.avg_hr != null ? String(rep.avg_hr) : ''].filter(Boolean).join(' · '),
    recovery: rep.recovery
      ? {
          drop: `↓${rep.recovery.drop_bpm}`,
          length: rep.recovery.moving_ms >= 60000 ? t.value.recoveryMinutes(minutes(rep.recovery.moving_ms)) : t.value.recoverySeconds(String(Math.round(rep.recovery.moving_ms / 1000))),
          title: t.value.dropTitle(rep.recovery.peak_hr, rep.recovery.end_hr),
        }
      : null,
  }));
});
const columns = computed(() => `repeat(${reps.value.length * 2 + 1}, minmax(0, 1fr))`);
const crowded = computed(() => reps.value.length > 8);
const best = computed(() => {
  const list = props.intervals.reps;
  let index = 0;
  list.forEach((rep, i) => { if (rep.pace_s_per_km < list[index]!.pace_s_per_km) index = i; });
  return { pace: formatPaceSeconds(list[index]!.pace_s_per_km), index: index + 1 };
});
</script>

<template>
  <section class="surface-card intervals-card" :class="{ crowded }" :aria-label="t.repsTitle">
    <div class="section-head">
      <GlyphTile name="heart-rate" tone="heart" :size="40" />
      <h2>{{ t.repsTitle }}</h2>
    </div>
    <div class="reps" role="img" :aria-label="t.repsAria" :style="{ gridTemplateColumns: columns }">
      <div v-for="rep in reps" :key="rep.key" class="rep" :style="{ gridColumn: rep.column }">
        <b>{{ rep.pace }}</b>
        <span class="col" :style="{ height: rep.height }"></span>
        <small>{{ rep.caption }}</small>
      </div>
    </div>
    <div class="recs" :style="{ gridTemplateColumns: columns }">
      <template v-for="rep in reps" :key="rep.key">
        <div v-if="rep.recovery" class="rec" :title="rep.recovery.title" :style="{ gridColumn: rep.recoveryColumn }">
          <b>{{ rep.recovery.drop }}</b><small>{{ rep.recovery.length }}</small>
        </div>
      </template>
    </div>
    <div class="foot">
      <span class="chip">{{ t.fastAverage(formatPaceSeconds(intervals.fast_pace_s_per_km)) }}</span>
      <span class="chip">{{ t.fastBest(best.pace, best.index) }}</span>
      <span v-if="intervals.recovery_drop_bpm != null" class="chip">{{ t.dropAverage(String(Math.round(intervals.recovery_drop_bpm))) }}</span>
    </div>
  </section>
</template>

<style scoped>
.intervals-card { container-type: inline-size; padding: 22px; }
.section-head { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.section-head h2 { margin: 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.reps { display: grid; align-items: end; column-gap: 8px; height: 190px; }
.rep { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; height: 100%; min-width: 0; }
.rep b { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rep .col { width: 100%; max-height: calc(100% - 52px); border-radius: 10px 10px 5px 5px; background: linear-gradient(180deg, var(--heart), color-mix(in srgb, var(--heart) 38%, transparent)); }
.rep small { color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.recs { display: grid; column-gap: 8px; margin-top: 10px; }
.rec { display: grid; justify-items: center; gap: 1px; min-width: 0; padding: 7px 4px; border: 1px solid color-mix(in srgb, var(--activity) 26%, transparent); border-radius: 12px; background: color-mix(in srgb, var(--activity) 10%, transparent); }
.rec b { color: var(--activity); font-family: 'Inter', var(--font-sans); font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; }
.rec small { max-width: 100%; overflow: hidden; color: var(--subtle); font-size: var(--fs-2xs); text-overflow: ellipsis; white-space: nowrap; }
.foot { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.chip { padding: 6px 12px; border-radius: 12px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
/* 快段多了柱窄：柱底那行和恢复牌的小字收起来，读数留在悬停提示和分段表里。 */
.crowded .rep small, .crowded .rec small { display: none; }
.crowded .rep b { font-size: var(--fs-xs); }
@container (max-width: 520px) {
  .rep small, .rec small { display: none; }
  .rep b { font-size: var(--fs-xs); }
}
</style>

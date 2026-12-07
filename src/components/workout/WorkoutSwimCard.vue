<script setup lang="ts">
/**
 * 泳池游泳：整场汇总（运动历史里的池长、趟数、SWOLF、配速、划频、按泳姿分的距离）和逐趟明细（明细里的 laps[].pool）。
 * 云端没给的项不出现，不补 0。
 */
import { computed } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import type { SwimSummary, WorkoutLapRow } from '../../types';
import { useSwimCardText } from './swimCard.i18n';

const props = defineProps<{ swim: SwimSummary | null; laps: WorkoutLapRow[] }>();
const t = useSwimCardText();

const number = (value: number, digits = 0) => value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
const clock = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
const strokeName = (code: string | undefined) => {
  const names: Record<string, string> = t.value.stroke;
  return code ? names[code] ?? names.other : '—';
};

const tiles = computed(() => {
  const swim = props.swim;
  if (!swim) return [];
  const rows: { key: string; label: string; value: string; unit?: string }[] = [];
  if (swim.lengths != null) rows.push({ key: 'lengths', label: t.value.lengths, value: number(swim.lengths) });
  if (swim.main_stroke) rows.push({ key: 'main', label: t.value.mainStroke, value: strokeName(swim.main_stroke) });
  if (swim.swolf != null) rows.push({ key: 'swolf', label: t.value.swolf, value: number(swim.swolf) });
  if (swim.avg_pace_s_per_100m != null) rows.push({ key: 'avg', label: t.value.avgPace, value: clock(swim.avg_pace_s_per_100m), unit: t.value.per100 });
  if (swim.best_pace_s_per_100m != null) rows.push({ key: 'best', label: t.value.bestPace, value: clock(swim.best_pace_s_per_100m), unit: t.value.per100 });
  if (swim.stroke_rate_spm != null) rows.push({ key: 'rate', label: t.value.strokeRate, value: number(swim.stroke_rate_spm), unit: t.value.spm });
  if (swim.distance_per_stroke_m != null) rows.push({ key: 'dps', label: t.value.perStroke, value: number(swim.distance_per_stroke_m, 2), unit: t.value.meters });
  if (swim.strokes != null) rows.push({ key: 'strokes', label: t.value.strokes, value: number(swim.strokes) });
  return rows;
});

const byStroke = computed(() => Object.entries(props.swim?.distance_by_stroke_m ?? {})
  .filter(([, meters]) => meters > 0)
  .sort((a, b) => b[1] - a[1])
  .map(([stroke, meters]) => ({ stroke, label: strokeName(stroke), meters: `${number(meters)} ${t.value.meters}` })));

const lengths = computed(() => props.laps.filter((lap) => lap.pool).map((lap, index) => {
  const pool = lap.pool!;
  const seconds = pool.swim_ms != null ? pool.swim_ms / 1000 : lap.duration_seconds;
  return {
    index: index + 1,
    stroke: pool.stroke ? strokeName(pool.stroke) : '—',
    time: clock(seconds),
    strokes: pool.stroke_count != null ? number(pool.stroke_count) : '—',
    swolf: pool.swolf != null ? number(pool.swolf) : '—',
    rest: pool.rest_after_seconds ? `${number(pool.rest_after_seconds)}″` : '',
  };
}));

const poolNote = computed(() => (props.swim?.pool_length_m ? t.value.pool(number(props.swim.pool_length_m)) : ''));
</script>

<template>
  <section class="surface-card swim-card" :aria-label="t.title">
    <div class="section-head">
      <GlyphTile name="pace" tone="pace" :size="40" />
      <div><p class="section-eyebrow">{{ t.eyebrow }}</p><h2>{{ t.title }}</h2></div>
      <span v-if="poolNote" class="pool-note">{{ poolNote }}</span>
    </div>
    <dl v-if="tiles.length" class="swim-tiles">
      <div v-for="tile in tiles" :key="tile.key" class="swim-tile">
        <dt>{{ tile.label }}</dt>
        <dd><strong>{{ tile.value }}</strong><small v-if="tile.unit">{{ tile.unit }}</small></dd>
      </div>
    </dl>
    <div v-if="byStroke.length > 1" class="by-stroke">
      <p class="sub-head">{{ t.byStroke }}</p>
      <ul><li v-for="row in byStroke" :key="row.stroke"><span>{{ row.label }}</span><strong>{{ row.meters }}</strong></li></ul>
    </div>
    <div v-if="lengths.length" class="per-length">
      <p class="sub-head">{{ t.perLength }}</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>{{ t.colIndex }}</th><th>{{ t.colStroke }}</th><th>{{ t.colTime }}</th><th>{{ t.colStrokes }}</th><th>{{ t.colSwolf }}</th><th>{{ t.colRest }}</th></tr></thead>
          <tbody>
            <tr v-for="row in lengths" :key="row.index">
              <td>{{ row.index }}</td><td>{{ row.stroke }}</td><td>{{ row.time }}</td><td>{{ row.strokes }}</td><td>{{ row.swolf }}</td><td>{{ row.rest }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
.swim-card { padding: 22px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 18px; }
.section-head h2 { margin: 1px 0 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.section-eyebrow { margin: 0; color: var(--subtle); font-family: var(--font-mono); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: .16em; }
.pool-note { margin-left: auto; color: var(--subtle); font-size: var(--fs-xs); }
.swim-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 132px), 1fr)); gap: 14px 18px; margin: 0; }
.swim-tile { min-width: 0; }
.swim-tile dt { color: var(--muted); font-size: var(--fs-xs); overflow-wrap: anywhere; }
.swim-tile dd { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px; margin: 4px 0 0; font-variant-numeric: tabular-nums; }
.swim-tile strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xl); font-weight: 600; }
.swim-tile small { color: var(--subtle); font-size: var(--fs-2xs); }
.sub-head { margin: 20px 0 8px; color: var(--muted); font-size: var(--fs-sm); }
.by-stroke ul { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); }
.by-stroke li { display: flex; gap: 8px; color: var(--muted); }
.by-stroke strong { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
.table-wrap { max-height: 320px; overflow: auto; border-radius: 10px; background: var(--mat-inset); }
table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; padding: 8px 10px; background: var(--mat-inset); color: var(--subtle); font-size: var(--fs-2xs); font-weight: 600; text-align: left; white-space: nowrap; }
td { padding: 6px 10px; border-top: 1px solid var(--line); color: var(--ink); white-space: nowrap; }
td:first-child, th:first-child { color: var(--subtle); width: 2.5em; }
</style>

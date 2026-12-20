<script setup lang="ts">
/**
 * 泳池游泳：整场汇总（运动历史里的池长、趟数、SWOLF、配速、划频、按泳姿分的距离）和逐趟明细（明细里的 laps[].pool）。
 * 云端没给的项不出现，不补 0。
 *
 * 版式：汇总是一排凹槽读数格；各泳姿距离是一根分段条；逐趟先是一排小柱（一趟一根，高 = 用时，颜色 = 泳姿，
 * 池边休息是柱间的一道缝），下面才是明细表，休息另起一行，不占一整列空白。
 */
import { computed } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import type { SwimSummary, WorkoutLapRow } from '../../types';
import { intlLocale } from '../../i18n';
import { useSwimCardText } from './swimCard.i18n';

const props = defineProps<{ swim: SwimSummary | null; laps: WorkoutLapRow[] }>();
const t = useSwimCardText();

const number = (value: number, digits = 0) => value.toLocaleString(intlLocale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });
const clock = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
const strokeName = (code: string | undefined) => {
  const names: Record<string, string> = t.value.stroke;
  return code ? names[code] ?? names.other : '—';
};
/** 泳姿的颜色：各泳姿距离条、逐趟小柱、明细表的圆点同一套。 */
const STROKE_TONE: Record<string, string> = {
  freestyle: 'var(--pace)', breaststroke: 'var(--training)', backstroke: 'var(--sleep-light)', butterfly: 'var(--calories)', medley: 'var(--altitude)',
};
const strokeTone = (code: string | undefined) => (code ? STROKE_TONE[code] ?? 'var(--subtle)' : 'var(--subtle)');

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

const byStroke = computed(() => {
  const entries = Object.entries(props.swim?.distance_by_stroke_m ?? {}).filter(([, meters]) => meters > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, meters]) => sum + meters, 0) || 1;
  return entries.map(([stroke, meters]) => ({
    stroke, label: strokeName(stroke), meters: number(meters), share: meters / total, percent: `${Math.round((meters / total) * 100)}%`, tone: strokeTone(stroke),
  }));
});

const lengths = computed(() => props.laps.filter((lap) => lap.pool).map((lap, index) => {
  const pool = lap.pool!;
  const seconds = pool.swim_ms != null ? pool.swim_ms / 1000 : lap.duration_seconds;
  return {
    index: index + 1,
    seconds,
    tone: strokeTone(pool.stroke),
    stroke: pool.stroke ? strokeName(pool.stroke) : '—',
    time: clock(seconds),
    strokes: pool.stroke_count != null ? number(pool.stroke_count) : '—',
    swolf: pool.swolf != null ? number(pool.swolf) : '—',
    rest: pool.rest_after_seconds ? `${number(pool.rest_after_seconds)}″` : '',
  };
}));

/** 小柱的高：最快那趟矮、最慢那趟顶格；差得再少也留出起码三成高，不是一排一样平的砖。 */
const bars = computed(() => {
  const times = lengths.value.map((row) => row.seconds).filter((value) => Number.isFinite(value) && value > 0);
  if (times.length < 2) return [];
  const lo = Math.min(...times);
  const hi = Math.max(...times);
  const span = Math.max(1, hi - lo);
  return lengths.value.map((row) => ({
    ...row,
    height: `${30 + (Math.max(0, row.seconds - lo) / span) * 70}%`,
    title: [`#${row.index}`, row.stroke, row.time, row.strokes !== '—' ? `${t.value.colStrokes} ${row.strokes}` : '', row.swolf !== '—' ? `SWOLF ${row.swolf}` : '']
      .filter(Boolean).join(' · '),
  }));
});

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
      <div class="stroke-bar" aria-hidden="true">
        <i v-for="row in byStroke" :key="row.stroke" :style="{ flexGrow: row.share, background: row.tone }"></i>
      </div>
      <ul>
        <li v-for="row in byStroke" :key="row.stroke" :style="{ '--tone': row.tone }">
          <span class="dot"></span><span class="name">{{ row.label }}</span>
          <strong>{{ row.meters }}<small>{{ t.meters }}</small></strong><em>{{ row.percent }}</em>
        </li>
      </ul>
    </div>
    <div v-if="lengths.length" class="per-length">
      <p class="sub-head">{{ t.perLength }}<span v-if="bars.length"> · {{ t.colTime }}</span></p>
      <div v-if="bars.length" class="length-bars" role="img" :aria-label="`${t.perLength} · ${t.colTime}`">
        <template v-for="bar in bars" :key="bar.index">
          <span class="bar" :title="bar.title" :style="{ '--h': bar.height, '--tone': bar.tone }"><i></i></span>
          <span v-if="bar.rest" class="rest" :title="`${t.colRest} ${bar.rest}`"><small>{{ bar.rest }}</small></span>
        </template>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>{{ t.colIndex }}</th><th>{{ t.colStroke }}</th><th class="num">{{ t.colTime }}</th><th class="num">{{ t.colStrokes }}</th><th class="num">{{ t.colSwolf }}</th></tr></thead>
          <tbody>
            <template v-for="row in lengths" :key="row.index">
              <tr>
                <td>{{ row.index }}</td>
                <td><span class="stroke-cell" :style="{ '--tone': row.tone }"><span class="dot"></span>{{ row.stroke }}</span></td>
                <td class="num">{{ row.time }}</td><td class="num">{{ row.strokes }}</td><td class="num">{{ row.swolf }}</td>
              </tr>
              <tr v-if="row.rest" class="rest-row"><td></td><td colspan="4"><span>{{ t.colRest }} {{ row.rest }}</span></td></tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
.swim-card { container-type: inline-size; padding: 22px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 18px; }
.section-head h2 { margin: 1px 0 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.section-eyebrow { margin: 0; color: var(--subtle); font-family: var(--font-mono); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: .16em; }
.pool-note { margin-left: auto; padding: 5px 12px; border-radius: 999px; background: color-mix(in srgb, var(--pace) 12%, var(--mat-inset)); color: var(--ink); font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; }

/* 汇总：凹槽读数格，四格一行（窄了自动折）。 */
.swim-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 0; }
.swim-tile { display: grid; gap: 6px; min-width: 0; padding: 12px 14px; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.swim-tile dt { color: var(--muted); font-size: var(--fs-xs); font-weight: 600; overflow-wrap: anywhere; }
.swim-tile dd { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px; margin: 0; font-variant-numeric: tabular-nums; }
.swim-tile strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xl); font-weight: 650; letter-spacing: -.01em; }
.swim-tile small { color: var(--subtle); font-size: var(--fs-xs); }

.sub-head { margin: 22px 0 10px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.sub-head span { color: var(--subtle); font-weight: 500; }

/* 各泳姿距离：一根分段条 + 一行图例。 */
.stroke-bar { display: flex; gap: 3px; height: 10px; overflow: hidden; border-radius: 999px; }
.stroke-bar i { min-width: 6px; border-radius: 999px; }
.by-stroke ul { display: flex; flex-wrap: wrap; gap: 8px 22px; margin: 10px 0 0; padding: 0; list-style: none; font-size: var(--fs-sm); }
.by-stroke li { display: inline-flex; align-items: baseline; gap: 8px; color: var(--muted); }
.by-stroke .dot { width: 8px; height: 8px; align-self: center; border-radius: 50%; background: var(--tone); }
.by-stroke strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-weight: 650; font-variant-numeric: tabular-nums; }
.by-stroke strong small { margin-left: 2px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 500; }
.by-stroke em { color: var(--subtle); font-size: var(--fs-xs); font-style: normal; font-variant-numeric: tabular-nums; }

/* 逐趟小柱：一趟一根，柱间的缝是池边休息。 */
.length-bars { display: flex; align-items: flex-end; gap: 3px; height: 92px; margin-bottom: 12px; padding: 24px 12px 8px; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.length-bars .bar { display: flex; flex: 1 1 0; align-items: flex-end; min-width: 3px; max-width: 16px; height: 100%; }
.length-bars .bar i { width: 100%; height: var(--h); border-radius: 3px 3px 1.5px 1.5px; background: var(--tone); opacity: .85; transition: opacity .15s ease; }
.length-bars .bar:hover i { opacity: 1; }
.length-bars .rest { position: relative; display: flex; flex: none; justify-content: center; width: 14px; height: 100%; }
.length-bars .rest::before { width: 0; height: 100%; content: ''; border-left: 1.5px dashed color-mix(in srgb, var(--subtle) 70%, transparent); }
.length-bars .rest small { position: absolute; top: -20px; left: 50%; padding: 0 4px; border-radius: 6px; background: var(--mat-inset); color: var(--subtle); font-size: 11px; font-variant-numeric: tabular-nums; translate: -50% 0; white-space: nowrap; }

/* 明细表：数字靠右对齐、等宽；休息单独一行。 */
.table-wrap { max-height: 300px; overflow: auto; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); scrollbar-width: thin; }
table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; z-index: 1; padding: 9px 14px; background: var(--mat-inset); color: var(--muted); font-size: var(--fs-xs); font-weight: 600; text-align: left; white-space: nowrap; }
td { padding: 7px 14px; border-top: 1px solid var(--mat-line, var(--line)); color: var(--ink); white-space: nowrap; }
th.num, td.num { text-align: right; font-family: 'Inter', var(--font-sans); }
td:first-child, th:first-child { width: 2.5em; color: var(--subtle); }
.stroke-cell { display: inline-flex; align-items: center; gap: 8px; }
.stroke-cell .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--tone); }
.rest-row td { padding: 3px 14px; border-top: 0; }
.rest-row span { display: inline-block; padding: 1px 9px; border-radius: 999px; background: color-mix(in srgb, var(--subtle) 14%, transparent); color: var(--muted); font-size: var(--fs-xs); }
@container (max-width: 560px) { .swim-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (max-width: 420px) { .pool-note { margin-left: 0; } }
</style>

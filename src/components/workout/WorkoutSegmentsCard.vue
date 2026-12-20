<script setup lang="ts">
/**
 * 「分段」卡：同一场运动按三种方式切开看，有哪种出哪种。
 * - 公里：每公里一行。配速画成横条，越快越长；最快那公里绿、最慢那公里橙。这一公里里停过就在条后标「停 m:ss」，
 *   用时、配速、心率、步频都只算运动中（core::storage::workout_series 的 apply_moving_time）。最后不满一公里的那段写实际距离。
 * - 间歇：手表按课表切的段（laps[].stats.kind）。上面是心率曲线压在一条按段着色的色带上，下面是逐段明细；
 *   课表提前结束时手表补的几米小段淡显。
 * - 计圈：手动 / 自动计圈（不是间歇段，也不是泳池的趟）。
 * 没有的读数写「—」，不补 0。
 */
import { computed, ref, watch } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import SegmentTrack from '../SegmentTrack.vue';
import type { WorkoutLapKind, WorkoutLapRow, WorkoutPause, WorkoutSeriesSample, WorkoutSplitRow } from '../../types';
import { formatPaceSeconds } from '../../lib/metricSeries';
import { distanceUnitLabel, paceUnitLabel, shortDistanceUnitLabel, toBigDistance, toShortDistance, bigDistanceThresholdMeters } from '../../lib/units';
import { intlLocale } from '../../i18n';
import { useSegmentsText } from './segments.i18n';

const props = defineProps<{ splits: WorkoutSplitRow[]; laps: WorkoutLapRow[]; pauses: WorkoutPause[]; samples: WorkoutSeriesSample[] }>();
const t = useSegmentsText();

type Tab = 'km' | 'intervals' | 'laps';
const intervalLaps = computed(() => props.laps.filter((lap) => lap.stats?.kind));
const plainLaps = computed(() => props.laps.filter((lap) => !lap.stats?.kind && !lap.pool));
const tabs = computed(() => {
  const list: { value: Tab; label: string }[] = [];
  if (props.splits.length) list.push({ value: 'km', label: `${t.value.tabKm} ${props.splits.length}` });
  if (intervalLaps.value.length) list.push({ value: 'intervals', label: `${t.value.tabIntervals} ${intervalLaps.value.length}` });
  if (plainLaps.value.length > 1) list.push({ value: 'laps', label: `${t.value.tabLaps} ${plainLaps.value.length}` });
  return list;
});
/** 间歇课先看间歇；别的先看公里。 */
const tab = ref<Tab>('km');
watch(tabs, (list) => {
  if (list.some((item) => item.value === tab.value)) return;
  tab.value = list.find((item) => item.value === 'intervals')?.value ?? list[0]?.value ?? 'km';
}, { immediate: true });
watch(() => intervalLaps.value.length > 0, (has) => { if (has) tab.value = 'intervals'; }, { immediate: true });

const DASH = '—';
const clock = (seconds?: number | null) => {
  if (seconds == null || !Number.isFinite(seconds)) return DASH;
  const whole = Math.round(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const whole = (value?: number | null) => (value == null || !Number.isFinite(value) ? DASH : Math.round(value).toLocaleString(intlLocale()));
const pace = (secondsPerKm?: number | null) => formatPaceSeconds(secondsPerKm);
const distance = (meters: number) => (meters >= bigDistanceThresholdMeters()
  ? `${toBigDistance(meters).toFixed(2)} ${distanceUnitLabel()}`
  : `${Math.round(toShortDistance(meters))} ${shortDistanceUnitLabel()}`);

/* ---------- 公里 ---------- */
const kmRows = computed(() => props.splits.map((split) => {
  const moving = split.moving_seconds ?? split.duration_seconds;
  const paceSeconds = split.pace_min_per_km != null ? split.pace_min_per_km * 60 : moving > 0 && split.distance_m > 0 ? (moving * 1000) / split.distance_m : null;
  const paused = split.partial ? 0 : Math.max(0, split.duration_seconds - moving);
  return {
    key: split.index,
    label: split.partial ? toBigDistance(split.distance_m).toFixed(2) : String(split.index),
    partial: split.partial,
    paceSeconds,
    paused: paused > 5 ? clock(paused) : '',
    time: clock(moving),
    hr: whole(split.avg_hr),
    cadence: whole(split.avg_cadence_spm),
    stride: whole(split.avg_stride_cm),
  };
}));
type KmRow = (typeof kmRows.value)[number];
const full = computed(() => kmRows.value.filter((row): row is KmRow & { paceSeconds: number } => !row.partial && row.paceSeconds != null));
const fastest = computed(() => (full.value.length > 1 ? full.value.reduce((a, b) => (b.paceSeconds < a.paceSeconds ? b : a)) : null));
const slowest = computed(() => (full.value.length > 1 ? full.value.reduce((a, b) => (b.paceSeconds > a.paceSeconds ? b : a)) : null));
/** 横条长度：最慢那公里三成长、最快那公里顶满；不满一公里那段按它自己的配速算，超出两头就顶住。 */
const barShare = (paceSeconds: number | null) => {
  if (paceSeconds == null || !fastest.value || !slowest.value) return 0.6;
  const span = Math.max(1, slowest.value.paceSeconds - fastest.value.paceSeconds);
  return 0.3 + Math.min(1, Math.max(0, (slowest.value.paceSeconds - paceSeconds) / span)) * 0.7;
};
const barTone = (row: { key: number; partial: boolean }) => (row.key === fastest.value?.key ? 'var(--accent)' : row.key === slowest.value?.key ? 'var(--seg-slow)' : 'var(--activity)');
/** 前半 → 后半：整公里对半分，各自用总用时 ÷ 总距离。 */
const halves = computed(() => {
  const rows = props.splits.filter((split) => (split.moving_seconds ?? split.duration_seconds) > 0 && split.distance_m > 0);
  if (rows.length < 4) return null;
  const cut = Math.ceil(rows.length / 2);
  const paceOf = (list: WorkoutSplitRow[]) => (list.reduce((sum, split) => sum + (split.moving_seconds ?? split.duration_seconds), 0) * 1000) / list.reduce((sum, split) => sum + split.distance_m, 0);
  return { first: pace(paceOf(rows.slice(0, cut))), second: pace(paceOf(rows.slice(cut))) };
});
const pauseTotal = computed(() => {
  const spans = props.pauses.map((pause) => (Date.parse(pause.end_time) - Date.parse(pause.start_time)) / 1000).filter((seconds) => seconds >= 1);
  return spans.length ? { count: spans.length, time: clock(spans.reduce((a, b) => a + b, 0)) } : null;
});

/* ---------- 间歇 ---------- */
const KIND_TONE: Record<WorkoutLapKind, string> = {
  warmup: 'var(--sleep)', work: 'var(--heart)', rest: 'var(--activity)', recovery: 'var(--activity)', cooldown: 'var(--seg-cooldown)',
};
const lapSeconds = (lap: WorkoutLapRow) => (lap.stats?.moving_ms != null ? lap.stats.moving_ms / 1000 : lap.duration_seconds);
const lapRow = (lap: WorkoutLapRow, index: number) => {
  const kind = lap.stats?.kind;
  const seconds = lapSeconds(lap);
  const paceSeconds = lap.stats?.pace_s_per_km ?? (seconds > 0 && lap.distance_m > 0 ? (seconds * 1000) / lap.distance_m : null);
  return {
    key: lap.index,
    number: index + 1,
    kind: kind ? t.value.kind[kind] : '',
    tone: kind ? KIND_TONE[kind] : 'var(--subtle)',
    distance: lap.distance_m > 0 ? distance(lap.distance_m) : DASH,
    pace: lap.distance_m >= 20 ? pace(paceSeconds) : DASH,
    time: clock(seconds),
    hr: whole(lap.avg_hr),
    cadence: whole(lap.stats?.cadence_spm ?? lap.avg_cadence_spm),
    stride: whole(lap.stats?.stride_cm),
    calories: whole(lap.stats?.calories_kcal),
    dim: lap.distance_m < 50 && seconds < 30,
    seconds,
  };
};
const intervalRows = computed(() => intervalLaps.value.map(lapRow));
const ribbon = computed(() => intervalRows.value.map((row) => ({ key: row.key, grow: Math.max(row.seconds, 1), tone: row.tone, title: `${row.number} · ${row.kind} · ${row.time}` })));
const kindsShown = computed(() => {
  const seen = new Set(intervalLaps.value.map((lap) => lap.stats!.kind!));
  return (['warmup', 'work', 'rest', 'recovery', 'cooldown'] as WorkoutLapKind[])
    .filter((kind) => seen.has(kind))
    .map((kind) => ({ kind, label: t.value.kind[kind], tone: KIND_TONE[kind] }));
});
/** 心率曲线：横轴是第一段开始到最后一段结束，纵轴按这段时间里的最低 / 最高心率留点余量。 */
const hrPath = computed(() => {
  const laps = intervalLaps.value;
  if (!laps.length) return '';
  const start = Date.parse(laps[0]!.start_time);
  const end = Date.parse(laps[laps.length - 1]!.end_time);
  if (!(end > start)) return '';
  const points = props.samples
    .map((sample) => ({ at: Date.parse(sample.timestamp), hr: sample.heart_rate }))
    .filter((point): point is { at: number; hr: number } => point.hr != null && point.hr > 0 && point.at >= start && point.at <= end);
  if (points.length < 2) return '';
  const low = Math.min(...points.map((point) => point.hr)) - 4;
  const high = Math.max(...points.map((point) => point.hr)) + 4;
  const step = Math.max(1, Math.floor(points.length / 500));
  return points
    .filter((_, index) => index % step === 0)
    .map((point, index) => `${index ? 'L' : 'M'}${(((point.at - start) / (end - start)) * 1000).toFixed(1)},${(80 - ((point.hr - low) / (high - low)) * 74).toFixed(1)}`)
    .join('');
});

/* ---------- 计圈 ---------- */
const plainRows = computed(() => plainLaps.value.map(lapRow));
</script>

<template>
  <section class="surface-card segments-card" :aria-label="t.title">
    <div class="section-head">
      <GlyphTile name="pace" tone="activity" :size="40" />
      <h2>{{ t.title }}</h2>
      <SegmentTrack v-if="tabs.length > 1" class="seg-tabs" compact :items="tabs" :model-value="tab" :aria-label="t.tabsAria" @update:model-value="(value) => { tab = value as Tab; }" />
    </div>

    <div v-if="tab === 'km' && kmRows.length" class="km" :class="{ 'has-pause': kmRows.some((row) => row.paused) }">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{{ t.colKm }}</th><th class="bar-col">{{ t.colPace }} <small>{{ paceUnitLabel() }}</small></th>
              <th class="num">{{ t.colTime }}</th><th class="num">{{ t.colHr }}</th><th class="num">{{ t.colCadence }}</th><th class="num">{{ t.colStride }} <small>cm</small></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in kmRows" :key="row.key">
              <td :class="{ part: row.partial }">{{ row.label }}</td>
              <td class="bar-col">
                <span class="pace-bar" :style="{ '--tone': barTone(row) }">
                  <i :style="{ '--share': barShare(row.paceSeconds) }"></i><b>{{ pace(row.paceSeconds) }}</b>
                  <span v-if="row.paused" class="pause-chip">{{ t.paused(row.paused) }}</span>
                </span>
              </td>
              <td class="num">{{ row.time }}</td><td class="num hr">{{ row.hr }}</td><td class="num">{{ row.cadence }}</td><td class="num">{{ row.stride }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="fastest || halves || pauseTotal" class="foot">
        <span v-if="fastest" class="chip"><span class="dot" style="--tone: var(--accent)"></span>{{ t.fastest(fastest.key, pace(fastest.paceSeconds)) }}</span>
        <span v-if="slowest" class="chip"><span class="dot" style="--tone: var(--seg-slow)"></span>{{ t.slowest(slowest.key, pace(slowest.paceSeconds)) }}</span>
        <span v-if="halves" class="chip">{{ t.halves(halves.first, halves.second) }}</span>
        <span v-if="pauseTotal" class="chip pause">{{ t.pausedTotal(pauseTotal.count, pauseTotal.time) }}</span>
      </div>
    </div>

    <div v-else-if="tab === 'intervals' && intervalRows.length" class="intervals">
      <div class="ribbon-wrap" aria-hidden="true">
        <svg v-if="hrPath" class="hr-line" viewBox="0 0 1000 86" preserveAspectRatio="none"><path :d="hrPath" /></svg>
        <div class="ribbon"><i v-for="seg in ribbon" :key="seg.key" :title="seg.title" :style="{ flexGrow: seg.grow, background: seg.tone }"></i></div>
      </div>
      <ul class="legend">
        <li v-for="item in kindsShown" :key="item.kind"><span class="dot" :style="{ '--tone': item.tone }"></span>{{ item.label }}</li>
        <li v-if="hrPath"><svg width="18" height="8" aria-hidden="true"><path d="M1 6 6 2l4 3 7-4" stroke="var(--heart)" stroke-width="2" fill="none" /></svg>{{ t.heartRate }}</li>
      </ul>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{{ t.colIndex }}</th><th>{{ t.colType }}</th><th class="num">{{ t.colDistance }}</th><th class="num">{{ t.colPace }}</th><th class="num">{{ t.colTime }}</th>
              <th class="num">{{ t.colHr }}</th><th class="num">{{ t.colCadence }}</th><th class="num">{{ t.colStride }}</th><th class="num opt">{{ t.colCalories }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in intervalRows" :key="row.key" :class="{ dim: row.dim }">
              <td>{{ row.number }}</td>
              <td><span class="kind" :style="{ '--tone': row.tone }"><span class="dot"></span>{{ row.kind }}</span></td>
              <td class="num">{{ row.distance }}</td><td class="num">{{ row.pace }}</td><td class="num">{{ row.time }}</td>
              <td class="num hr">{{ row.hr }}</td><td class="num">{{ row.cadence }}</td><td class="num">{{ row.stride }}</td><td class="num opt">{{ row.calories }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-else-if="tab === 'laps' && plainRows.length" class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{{ t.colIndex }}</th><th class="num">{{ t.colDistance }}</th><th class="num">{{ t.colPace }}</th><th class="num">{{ t.colTime }}</th>
            <th class="num">{{ t.colHr }}</th><th class="num">{{ t.colCadence }}</th><th class="num">{{ t.colStride }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in plainRows" :key="row.key">
            <td>{{ row.number }}</td><td class="num">{{ row.distance }}</td><td class="num">{{ row.pace }}</td><td class="num">{{ row.time }}</td>
            <td class="num hr">{{ row.hr }}</td><td class="num">{{ row.cadence }}</td><td class="num">{{ row.stride }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.segments-card { --seg-slow: #E8833A; --seg-cooldown: #A78BFA; container-type: inline-size; padding: 22px; }
:root[data-theme='light'] .segments-card { --seg-slow: #C7651C; --seg-cooldown: #7C5CE0; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 16px; }
.section-head h2 { margin: 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.seg-tabs { margin-left: auto; }

.table-wrap { max-height: 460px; overflow: auto; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); scrollbar-width: thin; }
table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; z-index: 1; padding: 9px 12px; background: var(--mat-inset); color: var(--muted); font-size: var(--fs-xs); font-weight: 600; text-align: left; white-space: nowrap; }
th small { color: var(--subtle); font-weight: 500; }
td { padding: 6px 12px; border-top: 1px solid var(--mat-line, var(--line)); color: var(--ink); white-space: nowrap; }
th.num, td.num { text-align: right; font-family: 'Inter', var(--font-sans); }
td:first-child { color: var(--muted); font-weight: 600; }
td.part { font-size: var(--fs-xs); }
td.hr { color: var(--heart); font-weight: 600; }
tr.dim td { opacity: .5; }

/* 公里：配速条占满剩下的宽。 */
.bar-col { width: 100%; min-width: 200px; }
.pace-bar { display: flex; align-items: center; height: 24px; }
/* 条后面要留出配速数字（有暂停的表再加「停 m:ss」）的位置：条长 = 剩下的宽 × 比例，整张表同一个比例尺。 */
.km { --label-room: 70px; }
.km.has-pause { --label-room: 170px; }
.pace-bar i { flex: none; width: calc((100% - var(--label-room)) * var(--share)); height: 100%; border-radius: 7px; background: linear-gradient(90deg, color-mix(in srgb, var(--tone) 50%, transparent), var(--tone)); }
.pace-bar b { flex: none; margin-left: 10px; font-family: 'Inter', var(--font-sans); font-size: var(--fs-md); font-weight: 650; }
.pause-chip { flex: none; margin-left: 8px; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--warning) 14%, transparent); color: var(--warning); font-size: var(--fs-xs); }

.foot { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.chip { display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 12px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.chip.pause { color: var(--warning); }
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }

/* 间歇：心率曲线叠在色带上方。 */
.ribbon-wrap { margin-bottom: 8px; }
.hr-line { display: block; width: 100%; height: 86px; }
.hr-line path { fill: none; stroke: var(--heart); stroke-width: 2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.ribbon { display: flex; gap: 2px; height: 26px; margin-top: 4px; }
.ribbon i { flex-basis: 0; min-width: 3px; border-radius: 6px; opacity: .9; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0 0 12px; padding: 0; list-style: none; color: var(--muted); font-size: var(--fs-sm); }
.legend li { display: inline-flex; align-items: center; gap: 6px; }
.kind { display: inline-flex; align-items: center; gap: 7px; color: var(--tone); font-weight: 600; }
.kind .dot { background: var(--tone); }

/* 窄卡：列距收紧，千卡这一列收起（表格存成 CSV 时仍在）。 */
@container (max-width: 680px) {
  .seg-tabs { margin-left: 0; }
  .bar-col { min-width: 150px; }
  th, td { padding-inline: 7px; }
  .opt { display: none; }
}
</style>

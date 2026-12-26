<script setup lang="ts">
/**
 * 「分段」卡：同一场运动按公里 / 间歇 / 计圈切开看。
 * 三种切法画的是同一张表：一行一段，配速条看快慢；间歇里「训练」是主行，热身 / 恢复 / 放松退成灰。
 */
import { computed, ref, watch } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import type { IntervalSummary, WorkoutLapKind, WorkoutLapRow, WorkoutSplitRow } from '../../types';
import { formatPaceSeconds } from '../../lib/metricSeries';
import {
  bigDistanceThresholdMeters,
  distanceUnitLabel,
  paceUnitLabel,
  shortDistanceUnitLabel,
  toBigDistance,
  toShortDistance,
} from '../../lib/units';
import { intlLocale } from '../../i18n';
import {
  lockedFocusKey,
  setHoverFocusSpan,
  toggleLockedFocusSpan,
  workoutFocusSpan,
  type WorkoutFocusSpan,
} from '../../composables/useWorkoutFocusSpan';
import { useSegmentsText } from './segments.i18n';

const props = defineProps<{
  splits: WorkoutSplitRow[];
  laps: WorkoutLapRow[];
  intervals?: IntervalSummary | null;
}>();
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
const distance = (meters: number) => (meters >= bigDistanceThresholdMeters()
  ? `${toBigDistance(meters).toFixed(2)} ${distanceUnitLabel()}`
  : `${Math.round(toShortDistance(meters))} ${shortDistanceUnitLabel()}`);

/** 三种切法画的是同一张表，先整理成同一种行。 */
interface Row {
  key: string;
  span: Omit<WorkoutFocusSpan, 'key'>;
  label: string;
  /** 间歇的阶段名（训练 / 恢复……）。 */
  name: string;
  tone: 'work' | 'rest' | '';
  /** 公里表每行都是一公里，不写这一栏。 */
  distance?: string;
  paceSeconds: number | null;
  paused: string;
  time: string;
  hr: string;
  hrTitle?: string;
  cadence: string;
  minor: boolean;
}

/* ---------- 公里 ---------- */
const kmRows = computed<Row[]>(() => props.splits.map((split) => {
  const moving = split.moving_seconds ?? split.duration_seconds;
  const paused = split.partial ? 0 : Math.max(0, split.duration_seconds - moving);
  return {
    key: `km-${split.index}`,
    span: { start: Date.parse(split.start_time), end: Date.parse(split.end_time) },
    label: split.partial ? (split.distance_m / 1000).toFixed(2) : String(split.index),
    name: '',
    tone: '',
    paceSeconds: split.pace_min_per_km != null ? split.pace_min_per_km * 60 : moving > 0 && split.distance_m > 0 ? (moving * 1000) / split.distance_m : null,
    paused: paused > 5 ? clock(paused) : '',
    time: clock(moving),
    hr: whole(split.avg_hr),
    cadence: whole(split.avg_cadence_spm),
    minor: split.partial,
  };
}));

/* ---------- 间歇 & 计圈 ---------- */
const recoveryTitleByLap = computed(() => {
  const map = new Map<number, string>();
  for (const rep of props.intervals?.reps ?? []) {
    if (rep.recovery) {
      map.set(rep.recovery.lap_index, `↓${rep.recovery.drop_bpm} bpm · ${t.value.dropTitle(rep.recovery.peak_hr, rep.recovery.end_hr)}`);
    }
  }
  return map;
});
const repIndexByLap = computed(() => new Map((props.intervals?.reps ?? []).map((rep, index) => [rep.lap_index, index])));

const lapRow = (lap: WorkoutLapRow, index: number): Row => {
  const kind: WorkoutLapKind | undefined = lap.stats?.kind;
  const seconds = lap.stats?.moving_ms != null ? lap.stats.moving_ms / 1000 : lap.duration_seconds;
  const rep = repIndexByLap.value.get(lap.index);
  return {
    key: rep != null ? `rep-${lap.index}` : `lap-${lap.index}`,
    span: { start: Date.parse(lap.start_time), end: Date.parse(lap.end_time), ...(rep != null ? { repIndex: rep } : {}) },
    label: String(index + 1),
    name: kind ? t.value.kind[kind] : '',
    tone: kind && kind !== 'work' ? 'rest' : kind === 'work' ? 'work' : '',
    distance: lap.distance_m > 0 ? distance(lap.distance_m) : DASH,
    paceSeconds: lap.distance_m < 20 ? null : lap.stats?.pace_s_per_km ?? (seconds > 0 ? (seconds * 1000) / lap.distance_m : null),
    paused: '',
    time: clock(seconds),
    hr: whole(lap.avg_hr),
    hrTitle: recoveryTitleByLap.value.get(lap.index),
    cadence: whole(lap.stats?.cadence_spm ?? lap.avg_cadence_spm),
    minor: lap.distance_m < 50 && seconds < 30,
  };
};

/* ---------- 画出来的那一张表 ---------- */
const rows = computed<Row[]>(() => (tab.value === 'km' ? kmRows.value : (tab.value === 'intervals' ? intervalLaps.value : plainLaps.value).map(lapRow)));
/** 配速条的长短：这张表里最慢到最快；零头段（不足一公里、几十米的计圈）不参与定两端。 */
const paceRange = computed(() => {
  const list = rows.value.filter((row) => !row.minor && row.paceSeconds != null).map((row) => row.paceSeconds!);
  return list.length > 1 ? { fast: Math.min(...list), slow: Math.max(...list) } : null;
});
const ratio = (row: Row) => {
  if (row.paceSeconds == null) return 0;
  if (!paceRange.value) return 0.55;
  const { fast, slow } = paceRange.value;
  return Math.min(1, Math.max(0, (slow - row.paceSeconds) / Math.max(1, slow - fast)));
};
/** 按公里看配速时，一公里的用时就是配速：同一个数不写两遍。英制下两者不同，照写。 */
const timeRepeatsPace = computed(() => tab.value === 'km' && rows.value.every((row) => row.minor || row.time === formatPaceSeconds(row.paceSeconds)));
const isFastest = (row: Row) => tab.value === 'km' && !row.minor && row.paceSeconds === paceRange.value?.fast;
const spanOf = (row: Row): WorkoutFocusSpan => ({ key: row.key, ...row.span });
</script>

<template>
  <section class="surface-card segments-card" :aria-label="t.title">
    <div class="section-head">
      <h2>{{ t.title }}</h2>
      <SegmentTrack v-if="tabs.length > 1" class="seg-tabs" compact :items="tabs" :model-value="tab" :aria-label="t.tabsAria" @update:model-value="(value) => { tab = value as Tab; }" />
    </div>

    <table v-if="rows.length" :key="tab">
      <thead>
        <tr>
          <th>{{ tab === 'km' ? t.colKm : tab === 'laps' ? t.colIndex : t.colType }}</th>
          <th v-if="tab !== 'km'" class="num">{{ t.colDistance }}</th>
          <th class="bar-col">{{ t.colPace }} <small>{{ paceUnitLabel() }}</small></th>
          <th v-if="!timeRepeatsPace" class="num">{{ t.colTime }}</th>
          <th class="num">{{ t.colHr }}</th>
          <th class="num opt">{{ t.colCadence }}</th>
        </tr>
      </thead>
      <tbody @pointerleave="setHoverFocusSpan(null)">
        <tr
          v-for="row in rows"
          :key="row.key"
          :class="[row.tone, { fastest: isFastest(row), minor: row.minor && tab !== 'km', focused: workoutFocusSpan?.key === row.key, locked: lockedFocusKey === row.key }]"
          @pointerenter="setHoverFocusSpan(spanOf(row))"
          @click="toggleLockedFocusSpan(spanOf(row))"
        >
          <td class="label"><i v-if="row.name">{{ row.label }}</i>{{ row.name || row.label }}</td>
          <td v-if="tab !== 'km'" class="num">{{ row.distance }}</td>
          <td class="bar-col">
            <span class="pace-bar"><i :style="{ '--share': 0.18 + ratio(row) * 0.82, '--alpha': 0.4 + ratio(row) * 0.6 }"></i><b>{{ formatPaceSeconds(row.paceSeconds) }}</b>
              <span v-if="row.paused" class="pause-mark" :title="t.paused(row.paused)">
                <svg viewBox="0 0 12 12" width="10" height="10" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="2.6" height="8" rx="1" /><rect x="7.4" y="2" width="2.6" height="8" rx="1" /></svg>
                {{ row.paused }}
              </span>
            </span>
          </td>
          <td v-if="!timeRepeatsPace" class="num">{{ row.time }}</td>
          <td class="num" :title="row.hrTitle || undefined">{{ row.hr }}</td>
          <td class="num opt">{{ row.cadence }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.segments-card { container-type: inline-size; padding: 16px 18px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-height: 32px; margin-bottom: 8px; }
.section-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
.seg-tabs { margin-left: auto; }

/* 表有多长卡就多高，跟着整页滚：卡里不再套一层自己的滚动（滚轮会停在里面）。 */
table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
th { padding: 4px 10px 8px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 500; text-align: left; white-space: nowrap; }
td { height: 36px; padding: 0 10px; color: var(--ink); white-space: nowrap; transition: background-color 120ms ease; }
td:first-child { border-radius: 12px 0 0 12px; }
td:last-child { border-radius: 0 12px 12px 0; }
.num { text-align: right; font-family: var(--font-num); }
.opt { color: var(--muted); }
.label { font-family: var(--font-num); font-weight: 600; }
.label i { display: inline-block; min-width: 1.9em; color: var(--subtle); font-style: normal; font-weight: 500; }
.minor td { opacity: .45; }
.rest td { color: var(--muted); }
.rest .label { font-weight: 500; }

tbody tr { cursor: pointer; }
tbody tr:hover td, .focused td { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.locked td { background: color-mix(in srgb, var(--ink) 9%, transparent); }

/* 配速条：快则长且实，慢则短且淡。间歇表里快段用心率色，恢复段退成灰。 */
.bar-col { width: 100%; min-width: 150px; }
.pace-bar { --tone: var(--pace); display: flex; align-items: center; gap: 10px; }
.work .pace-bar { --tone: var(--heart); }
.rest .pace-bar { --tone: var(--subtle); }
.pace-bar i { flex: none; width: calc((100% - 104px) * var(--share)); height: 10px; border-radius: 4px; background: var(--tone); opacity: var(--alpha); }
.pace-bar b { font-family: var(--font-num); font-weight: 650; }
.rest .pace-bar b { font-weight: 500; }
.fastest .label, .fastest .pace-bar b { color: var(--pace); }

.pause-mark { display: inline-flex; align-items: center; gap: 2px; color: var(--warning); font-size: var(--fs-2xs); font-weight: 600; }

@container (max-width: 600px) {
  .seg-tabs { margin-left: 0; }
  .bar-col { min-width: 110px; }
  th, td { padding-inline: 7px; }
  .opt { display: none; }
}
</style>

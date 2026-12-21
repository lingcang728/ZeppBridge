<script setup lang="ts">
/**
 * 「分段」卡：同一场运动按公里 / 间歇 / 计圈切开看。
 * - 极简降噪：精简列数，统一克制配色，不再在表里红绿混色或塞回落数字把心率列顶歪；
 * - 间歇页突出「训练」主行（左侧细色条 + 主字色），热身 / 恢复 / 放松柔和降权，节奏一眼分明；
 * - 公里页统一单色系 var(--pace) 配速条，紧致行高，无多余底部说明文字。
 */
import { computed, ref, watch } from 'vue';
import GlyphTile from '../GlyphTile.vue';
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
const pace = (secondsPerKm?: number | null) => formatPaceSeconds(secondsPerKm);
const distance = (meters: number) => (meters >= bigDistanceThresholdMeters()
  ? `${toBigDistance(meters).toFixed(2)} ${distanceUnitLabel()}`
  : `${Math.round(toShortDistance(meters))} ${shortDistanceUnitLabel()}`);

/* ---------- 公里 ---------- */
const kmRows = computed(() => props.splits.map((split) => {
  const moving = split.moving_seconds ?? split.duration_seconds;
  const paceSeconds = split.pace_min_per_km != null ? split.pace_min_per_km * 60 : moving > 0 && split.distance_m > 0 ? (moving * 1000) / split.distance_m : null;
  const paused = split.partial ? 0 : Math.max(0, split.duration_seconds - moving);
  const startMs = Date.parse(split.start_time);
  const endMs = Date.parse(split.end_time);
  return {
    key: split.index,
    focusKey: `km-${split.index}`,
    startMs,
    endMs,
    label: split.partial ? (split.distance_m / 1000).toFixed(2) : String(split.index),
    partial: split.partial,
    paceSeconds,
    paused: paused > 5 ? clock(paused) : '',
    time: clock(moving),
    hr: whole(split.avg_hr),
    cadence: whole(split.avg_cadence_spm),
  };
}));
type KmRow = (typeof kmRows.value)[number];
const full = computed(() => kmRows.value.filter((row): row is KmRow & { paceSeconds: number } => !row.partial && row.paceSeconds != null));
const fastest = computed(() => (full.value.length > 1 ? full.value.reduce((a, b) => (b.paceSeconds < a.paceSeconds ? b : a)) : null));
const slowest = computed(() => (full.value.length > 1 ? full.value.reduce((a, b) => (b.paceSeconds > a.paceSeconds ? b : a)) : null));

const paceRatio = (paceSeconds: number | null) => {
  if (paceSeconds == null || !fastest.value || !slowest.value) return 0.55;
  const span = Math.max(1, slowest.value.paceSeconds - fastest.value.paceSeconds);
  return Math.min(1, Math.max(0, (slowest.value.paceSeconds - paceSeconds) / span));
};
const barShare = (paceSeconds: number | null) => 0.28 + paceRatio(paceSeconds) * 0.72;
const barOpacity = (paceSeconds: number | null) => (0.32 + paceRatio(paceSeconds) * 0.58).toFixed(2);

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

const repIndexByLap = computed(() => {
  const map = new Map<number, number>();
  (props.intervals?.reps ?? []).forEach((rep, idx) => map.set(rep.lap_index, idx));
  return map;
});

const lapSeconds = (lap: WorkoutLapRow) => (lap.stats?.moving_ms != null ? lap.stats.moving_ms / 1000 : lap.duration_seconds);
const lapRow = (lap: WorkoutLapRow, index: number) => {
  const kind: WorkoutLapKind | undefined = lap.stats?.kind;
  const seconds = lapSeconds(lap);
  const paceSeconds = lap.stats?.pace_s_per_km ?? (seconds > 0 && lap.distance_m > 0 ? (seconds * 1000) / lap.distance_m : null);
  const startMs = Date.parse(lap.start_time);
  const endMs = Date.parse(lap.end_time);
  const repIdx = repIndexByLap.value.get(lap.index);
  return {
    key: lap.index,
    focusKey: repIdx != null ? `rep-${lap.index}` : `lap-${lap.index}`,
    startMs,
    endMs,
    repIndex: repIdx,
    number: index + 1,
    kind: kind ? t.value.kind[kind] : '',
    isWork: kind === 'work',
    distance: lap.distance_m > 0 ? distance(lap.distance_m) : DASH,
    pace: lap.distance_m >= 20 ? pace(paceSeconds) : DASH,
    time: clock(seconds),
    hr: whole(lap.avg_hr),
    hrTitle: recoveryTitleByLap.value.get(lap.index) ?? '',
    cadence: whole(lap.stats?.cadence_spm ?? lap.avg_cadence_spm),
    dim: lap.distance_m < 50 && seconds < 30,
  };
};
const spanOf = (row: { focusKey: string; startMs: number; endMs: number; repIndex?: number }): WorkoutFocusSpan => ({
  key: row.focusKey,
  start: row.startMs,
  end: row.endMs,
  ...(row.repIndex != null ? { repIndex: row.repIndex } : {}),
});
const intervalRows = computed(() => intervalLaps.value.map(lapRow));
const plainRows = computed(() => plainLaps.value.map(lapRow));
</script>

<template>
  <section class="surface-card segments-card" :aria-label="t.title">
    <div class="section-head">
      <GlyphTile name="pace" tone="pace" :size="36" />
      <h2>{{ t.title }}</h2>
      <SegmentTrack v-if="tabs.length > 1" class="seg-tabs" compact :items="tabs" :model-value="tab" :aria-label="t.tabsAria" @update:model-value="(value) => { tab = value as Tab; }" />
    </div>

    <div v-if="tab === 'km' && kmRows.length" class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{{ t.colKm }}</th>
            <th class="bar-col">{{ t.colPace }} <small>{{ paceUnitLabel() }}</small></th>
            <th class="num">{{ t.colTime }}</th>
            <th class="num">{{ t.colHr }}</th>
            <th class="num opt">{{ t.colCadence }}</th>
          </tr>
        </thead>
        <tbody @pointerleave="setHoverFocusSpan(null)">
          <tr
            v-for="row in kmRows"
            :key="row.key"
            :class="{ fastest: row.key === fastest?.key, focused: workoutFocusSpan?.key === row.focusKey, locked: lockedFocusKey === row.focusKey }"
            @pointerenter="setHoverFocusSpan(spanOf(row))"
            @click="toggleLockedFocusSpan(spanOf(row))"
          >
            <td :class="{ part: row.partial }">{{ row.label }}</td>
            <td class="bar-col">
              <span class="pace-bar">
                <i :style="{ '--share': barShare(row.paceSeconds), '--alpha': barOpacity(row.paceSeconds) }"></i>
                <b>{{ pace(row.paceSeconds) }}</b>
                <span v-if="row.key === fastest?.key" class="fast-dot" aria-hidden="true"></span>
              </span>
            </td>
            <td class="num">
              <span class="time-cell">
                <span>{{ row.time }}</span>
                <span v-if="row.paused" class="pause-mark" :title="t.paused(row.paused)">
                  <svg viewBox="0 0 12 12" width="10" height="10" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="2.6" height="8" rx="1" /><rect x="7.4" y="2" width="2.6" height="8" rx="1" /></svg>
                  {{ row.paused }}
                </span>
              </span>
            </td>
            <td class="num">{{ row.hr }}</td>
            <td class="num opt muted">{{ row.cadence }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="tab === 'intervals' && intervalRows.length" class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{{ t.colType }}</th>
            <th class="num">{{ t.colDistance }}</th>
            <th class="num">{{ t.colPace }} <small>{{ paceUnitLabel() }}</small></th>
            <th class="num">{{ t.colTime }}</th>
            <th class="num">{{ t.colHr }}</th>
            <th class="num opt">{{ t.colCadence }}</th>
          </tr>
        </thead>
        <tbody @pointerleave="setHoverFocusSpan(null)">
          <tr
            v-for="row in intervalRows"
            :key="row.key"
            :class="{ dim: row.dim, work: row.isWork, rest: !row.isWork, focused: workoutFocusSpan?.key === row.focusKey, locked: lockedFocusKey === row.focusKey }"
            @pointerenter="setHoverFocusSpan(spanOf(row))"
            @click="toggleLockedFocusSpan(spanOf(row))"
          >
            <td>
              <span class="phase">
                <i class="phase-bar" aria-hidden="true"></i>
                <span class="phase-num">{{ row.number }}</span>
                <span class="phase-name">{{ row.kind }}</span>
              </span>
            </td>
            <td class="num">{{ row.distance }}</td>
            <td class="num pace-val">{{ row.pace }}</td>
            <td class="num">{{ row.time }}</td>
            <td class="num" :title="row.hrTitle || undefined">{{ row.hr }}</td>
            <td class="num opt muted">{{ row.cadence }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="tab === 'laps' && plainRows.length" class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{{ t.colIndex }}</th>
            <th class="num">{{ t.colDistance }}</th>
            <th class="num">{{ t.colPace }} <small>{{ paceUnitLabel() }}</small></th>
            <th class="num">{{ t.colTime }}</th>
            <th class="num">{{ t.colHr }}</th>
            <th class="num opt">{{ t.colCadence }}</th>
          </tr>
        </thead>
        <tbody @pointerleave="setHoverFocusSpan(null)">
          <tr
            v-for="row in plainRows"
            :key="row.key"
            :class="{ focused: workoutFocusSpan?.key === row.focusKey, locked: lockedFocusKey === row.focusKey }"
            @pointerenter="setHoverFocusSpan(spanOf(row))"
            @click="toggleLockedFocusSpan(spanOf(row))"
          >
            <td>{{ row.number }}</td>
            <td class="num">{{ row.distance }}</td>
            <td class="num pace-val">{{ row.pace }}</td>
            <td class="num">{{ row.time }}</td>
            <td class="num">{{ row.hr }}</td>
            <td class="num opt muted">{{ row.cadence }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.segments-card { container-type: inline-size; padding: 16px 18px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 10px; }
.section-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
.seg-tabs { margin-left: auto; }

/* 舞台模式由外层 StageWindow 的 window-body 承载完整高度与滚动，不再把表格硬锁在 410px 截断，
   让长距离分段可以自然拉满舞台高度、大幅减少滚动；经典两栏模式保留 620px 上限防止全马拖太长。 */
.table-wrap { overflow-x: auto; border-radius: 12px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); scrollbar-width: thin; }
:global(.mode-classic) .table-wrap { max-height: 620px; overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; z-index: 1; padding: 8px 12px; background: var(--mat-inset); color: var(--subtle); font-size: var(--fs-xs); font-weight: 600; text-align: left; white-space: nowrap; }
th small { color: var(--subtle); opacity: .75; font-weight: 500; }
td { padding: 6px 12px; border-top: 1px solid var(--mat-line, var(--line)); color: var(--ink); white-space: nowrap; }
th.num, td.num { text-align: right; font-family: 'Inter', var(--font-sans); }
td.muted { color: var(--muted); }
td:first-child { color: var(--muted); font-weight: 600; }
td.part { font-size: var(--fs-xs); }
td.pace-val { font-weight: 650; }
tr.dim td { opacity: .42; }

/* 间歇表主次分明：训练行清晰、其余阶段柔和降权，整张表不再红绿杂乱。 */
tbody tr { cursor: pointer; transition: background-color 120ms ease; }
tbody tr:hover td,
tbody tr.focused td { background: color-mix(in srgb, var(--pace) 9%, transparent); }
tbody tr.locked td { background: color-mix(in srgb, var(--pace) 14%, transparent); }
tr.work td { background: color-mix(in srgb, var(--heart) 5.5%, transparent); color: var(--ink); }
tr.work:hover td,
tr.work.focused td { background: color-mix(in srgb, var(--heart) 11%, transparent); }
tr.work.locked td { background: color-mix(in srgb, var(--heart) 16%, transparent); }
tr.rest td { color: var(--muted); }
tr.rest td.pace-val { font-weight: 500; }

.phase { display: inline-flex; align-items: center; gap: 8px; }
.phase-bar { width: 3px; height: 14px; border-radius: 2px; background: var(--mat-line); }
tr.work .phase-bar { background: var(--heart); }
.phase-num { min-width: 1.4em; color: var(--subtle); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xs); font-weight: 600; }
.phase-name { color: var(--muted); font-weight: 500; }
tr.work .phase-name { color: var(--ink); font-weight: 650; }

/* 公里单色系配速条：纤细干净，快则长且实，慢则短且淡。 */
.bar-col { width: 100%; min-width: 180px; }
.pace-bar { display: flex; align-items: center; height: 14px; }
.pace-bar i {
  flex: none;
  width: calc((100% - 62px) * var(--share));
  height: 100%;
  border-radius: 5px;
  background: var(--pace);
  opacity: var(--alpha);
}
.pace-bar b { flex: none; margin-left: 10px; color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-sm); font-weight: 650; }
tr.fastest td:first-child,
tr.fastest .pace-bar b { color: var(--pace); }
.fast-dot { flex: none; width: 5px; height: 5px; margin-left: 5px; border-radius: 50%; background: var(--pace); }

.time-cell { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; }
.pause-mark {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 5px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--warning) 14%, transparent);
  color: var(--warning);
  font-size: var(--fs-2xs);
  font-weight: 600;
}

@container (max-width: 600px) {
  .seg-tabs { margin-left: 0; }
  .bar-col { min-width: 130px; }
  th, td { padding-inline: 8px; }
  .opt { display: none; }
}
</style>

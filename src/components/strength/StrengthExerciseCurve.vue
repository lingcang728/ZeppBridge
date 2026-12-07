<script setup lang="ts">
/* 一个动作练得怎么样：选动作 → 选看哪一样 → 曲线 → 纪录（点一项打开那一场）。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import CapsuleWheel from '../CapsuleWheel.vue';
import SegmentTrack from '../SegmentTrack.vue';
import SwapChart from '../SwapChart.vue';
import MetricInfoButton from '../MetricInfoButton.vue';
import Icon from '../Icon.vue';
import { useStrengthText } from './strength.i18n';
import { useMessages } from '../../i18n';
import { useStrengthCatalog } from '../../composables/useStrengthCatalog';
import { strengthCatalogMessages } from '../../lib/strengthCatalog.i18n';
import { exerciseLabel } from '../../lib/strength/label';
import { CURVE_METRIC, curvePoints, curvesOf, type CurveKind, type CurvePoint } from '../../lib/strength/progress';
import { curveOption } from '../../lib/strength/charts';
import { kgIn } from '../../lib/strengthFormat';
import { chartPalette } from '../../lib/echartsSetup';
import { metricColor } from '../../lib/metricTone';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatNumber } from '../../lib/format';
import { bodyMassUnitLabel } from '../../lib/units';
import { announceChartSwap } from '../../lib/chartSwap';
import { riseIn } from '../../lib/motion/rise';
import type { StrengthExerciseProgress, StrengthRecord } from '../../types';

const props = defineProps<{ exercises: StrengthExerciseProgress[]; titleId: string }>();
const emit = defineEmits<{ edit: [exercise: StrengthExerciseProgress] }>();

const t = useStrengthText();
const catalog = useMessages(strengthCatalogMessages);
const zepp = useStrengthCatalog(computed(() => props.exercises.length > 0));
const nameOf = (exercise: StrengthExerciseProgress) => exerciseLabel(exercise, catalog.value, zepp.value.get(exercise.actionCode)?.name);

/** 换范围、改名以后还停在同一个动作上；它不在了就回到练得最多的那个。 */
const code = ref<number | null>(null);
const exercise = computed(() => props.exercises.find((one) => one.actionCode === code.value) ?? props.exercises[0] ?? null);
const items = computed(() => props.exercises.map((one) => ({ value: one.actionCode, label: nameOf(one) })));

/* 动作滚轮（液态玻璃胶囊，可拖、可滚轮）：宽度跟着这一行剩下的地方走，不写死——写死 300px 时窄窗口里右边被裁掉半截。 */
const pick = ref<HTMLElement | null>(null);
const wheelSpan = ref(300);
let pickObserver: ResizeObserver | null = null;
const fitWheel = () => {
  const el = pick.value;
  if (!el) return;
  // 减掉右边编辑钮和间距。
  wheelSpan.value = Math.round(Math.max(200, Math.min(560, el.clientWidth - 46)));
};
onMounted(() => {
  pickObserver = new ResizeObserver(fitWheel);
  if (pick.value) pickObserver.observe(pick.value);
  fitWheel();
});
onBeforeUnmount(() => pickObserver?.disconnect());
/* 换动作、换看哪一样：曲线交叉溶解，纪录几格从下方依次浮上来。 */
const pickExercise = (value: number) => {
  if (value === exercise.value?.actionCode) return;
  announceChartSwap(0, 0);
  code.value = value;
};

const picked = ref<CurveKind>('top_weight');
const curves = computed(() => (exercise.value ? curvesOf(exercise.value) : []));
const curve = computed<CurveKind>(() => (curves.value.includes(picked.value) ? picked.value : curves.value[0] ?? 'top_weight'));
const curveItems = computed(() => curves.value.map((value) => ({ value, label: t.value.curve[value] })));
const pickCurve = (value: CurveKind) => { announceChartSwap(0, 0); picked.value = value; };

const unit = computed<'kg' | 'lb'>(() => exercise.value?.weightUnit ?? (bodyMassUnitLabel() === 'lb' ? 'lb' : 'kg'));
const number = (value: number) => formatNumber(value, { maximumFractionDigits: value >= 1000 ? 0 : 1 });
const mass = (kg: number) => `${number(kgIn(kg, unit.value))} ${unit.value}`;

const weight = ref<number | null>(null);
const weights = computed(() => exercise.value?.commonWeightsKg ?? []);
const weightNow = computed(() => (weight.value !== null && weights.value.includes(weight.value) ? weight.value : weights.value[0] ?? null));
const weightItems = computed(() => [...weights.value].sort((a, b) => b - a).map((kg) => ({ value: kg, label: mass(kg) })));
watch(() => exercise.value?.actionCode, () => { weight.value = null; });

const dayFormat = computed(() => {
  const dates = exercise.value?.sessions ?? [];
  const years = new Set(dates.map((one) => one.date.slice(0, 4)));
  return displayDateTimeFormatter(years.size > 1 ? { year: '2-digit', month: 'numeric', day: 'numeric' } : { month: 'numeric', day: 'numeric' });
});
const day = (date: string) => dayFormat.value.format(parseDisplayDate(date));

const points = computed(() => (exercise.value ? curvePoints(exercise.value, curve.value, unit.value, weightNow.value) : []));
const isReps = computed(() => curve.value === 'reps_at_weight' || curve.value === 'max_reps');
const lines = ({ session, record }: CurvePoint): string[] => {
  const out: string[] = [];
  if (session.topWeightKg !== null) out.push(`${t.value.curve.top_weight} ${t.value.weightReps(mass(session.topWeightKg), session.topWeightReps ?? 0)}`);
  if (curve.value === 'reps_at_weight' && weightNow.value !== null) {
    const at = curvePoints(exercise.value!, 'reps_at_weight', unit.value, weightNow.value).find((point) => point.session === session);
    if (at) out.push(t.value.weightReps(mass(weightNow.value), at.value));
  }
  if (session.estimatedOneRepMaxKg !== null && curve.value === 'one_rep_max') out.push(`${t.value.curve.one_rep_max} ${mass(session.estimatedOneRepMaxKg)}`);
  if (session.topWeightKg === null) out.push(`${t.value.curve.max_reps} ${t.value.reps(session.maxReps)}`);
  out.push(`${t.value.sets(session.sets)} · ${t.value.reps(session.reps)}${session.volumeKg === null ? '' : ` · ${mass(session.volumeKg)}`}`);
  if (session.volumeKg !== null && session.setsWithoutWeight) out.push(t.value.setsWithoutWeight(session.setsWithoutWeight));
  if (record) out.push(`★ ${t.value.newRecord}`);
  return out;
};
const option = computed(() => (points.value.length
  ? curveOption(points.value, {
    color: metricColor(CURVE_METRIC[curve.value]), palette: chartPalette.value, day, lines, number, whole: isReps.value,
  })
  : null));

interface Tile { key: string; label: string; value: string; aside: string | null; record: StrengthRecord; color: string }
const tiles = computed<Tile[]>(() => {
  const r = exercise.value?.records;
  if (!r) return [];
  const tile = (key: string, label: string, record: StrengthRecord | null, value: (one: StrengthRecord) => string, metric: string, aside: (one: StrengthRecord) => string | null = () => null): Tile[] =>
    (record ? [{ key, label, value: value(record), aside: aside(record), record, color: metricColor(metric) }] : []);
  const how = (one: StrengthRecord) => (one.weightKg !== null && one.reps !== null ? t.value.weightReps(mass(one.weightKg), one.reps) : null);
  const at = r.repsAtWeight.find((one) => one.weightKg !== null && weightNow.value !== null && Math.abs(one.weightKg - weightNow.value) < 0.005) ?? null;
  return [
    ...tile('maxWeight', t.value.record.maxWeight, r.maxWeight, (one) => mass(one.value), 'strength_top_weight', (one) => (one.reps === null ? null : `× ${one.reps}`)),
    ...tile('bestOneRepMax', t.value.record.bestOneRepMax, r.bestOneRepMax, (one) => mass(one.value), 'strength_one_rep_max', how),
    ...tile('bestSetVolume', t.value.record.bestSetVolume, r.bestSetVolume, (one) => mass(one.value), 'strength_volume', how),
    ...tile('bestSessionVolume', t.value.record.bestSessionVolume, r.bestSessionVolume, (one) => mass(one.value), 'strength_volume'),
    ...tile('repsAt', weightNow.value === null ? '' : t.value.recordAt(mass(weightNow.value)), at, (one) => t.value.reps(one.value), 'strength_reps'),
    ...tile('maxReps', t.value.record.maxReps, r.maxReps, (one) => t.value.reps(one.value), 'strength_reps'),
  ];
});
/** 纪录的日期带不带年：不是今年的就带。 */
const recordDay = (date: string) => displayDateTimeFormatter(
  date.slice(0, 4) === String(new Date().getFullYear()) ? { month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'numeric', day: 'numeric' },
).format(parseDisplayDate(date));
/* 纪录变了（换动作 / 换范围 / 换重量）：几格依次浮上来，不是原地一跳。 */
const tileList = ref<HTMLElement | null>(null);
watch(() => tiles.value.map((tile) => `${tile.key}:${tile.value}:${tile.record.date}`).join('|'), (now, before) => {
  if (!before || now === before) return;
  void nextTick(() => { riseIn(tileList.value?.children ?? [], { stagger: 35, distance: '10px', scale: 0.98 }); });
});
</script>

<template>
  <div class="curve">
    <header class="curve-head">
      <h2 :id="titleId">{{ t.title }}<MetricInfoButton metric="strength_progress" :label="t.title" /></h2>
      <slot name="range" />
    </header>
    <template v-if="exercise">
      <div class="curve-picks">
        <span ref="pick" class="pick-exercise">
          <CapsuleWheel :span="wheelSpan" :items="items" :model-value="exercise.actionCode" :aria-label="t.exerciseAria" @update:model-value="pickExercise(Number($event))" />
          <button type="button" class="edit-button" data-strength-edit :aria-label="t.edit" :title="t.edit" @click="emit('edit', exercise)"><Icon name="edit" :size="15" /></button>
        </span>
        <SegmentTrack v-if="curveItems.length > 1" compact :items="curveItems" :model-value="curve" :aria-label="t.curveAria" @update:model-value="pickCurve" />
      </div>
      <SegmentTrack
        v-if="curve === 'reps_at_weight' && weightItems.length > 1" class="weight-track" compact
        :items="weightItems" :model-value="weightNow ?? 0" :aria-label="t.weightAria" @update:model-value="announceChartSwap(0, 0); weight = Number($event)"
      />
      <SwapChart v-if="option" class="curve-chart" :option="option" :aria-label="t.chartAria(nameOf(exercise), t.curve[curve])" />
      <p v-else class="curve-empty">{{ t.emptyRange }}</p>
      <ul v-if="tiles.length" ref="tileList" class="record-tiles" :aria-label="t.records">
        <li v-for="tile in tiles" :key="tile.key">
          <RouterLink :to="`/workouts/${tile.record.workoutId}`" :aria-label="`${tile.label} ${tile.value} · ${t.openSession(recordDay(tile.record.date))}`" :style="{ '--tone': tile.color }">
            <small>{{ tile.label }}</small>
            <b>{{ tile.value }}</b>
            <span><i v-if="tile.aside">{{ tile.aside }}</i><i>{{ recordDay(tile.record.date) }}</i></span>
          </RouterLink>
        </li>
      </ul>
    </template>
    <p v-else class="curve-empty">{{ t.emptyRange }}</p>
  </div>
</template>

<style scoped>
.curve { display: grid; gap: var(--space-3); min-width: 0; }
.curve-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px var(--space-4); min-width: 0; }
.curve-head h2 { display: inline-flex; align-items: center; gap: 10px; margin: 0; color: var(--ink); font-size: var(--fs-xl); font-weight: 700; letter-spacing: -.01em; }
.curve-picks { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px var(--space-4); min-width: 0; }
.pick-exercise { display: flex; flex: 1 1 320px; align-items: center; gap: 8px; min-width: 0; max-width: 100%; }
.edit-button { display: inline-grid; flex: 0 0 auto; width: 32px; height: 32px; place-items: center; border: 0; border-radius: 999px; background: var(--mat-inset); color: var(--muted); cursor: pointer; }
.edit-button:hover { color: var(--ink); }
.edit-button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.weight-track { justify-self: end; max-width: 100%; }
.curve-chart { width: 100%; height: 240px; }
.curve-empty { display: flex; align-items: center; min-height: 120px; margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.record-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
.record-tiles li { min-width: 0; }
.record-tiles a { position: relative; display: grid; gap: 4px; min-width: 0; height: 100%; box-sizing: border-box; padding: 12px 14px 12px 16px; overflow: hidden; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); text-decoration: none; align-content: start; transition: background .18s ease; }
/* 左边一道这项纪录的颜色。 */
.record-tiles a::before { position: absolute; top: 12px; bottom: 12px; left: 0; width: 3px; content: ''; border-radius: 0 3px 3px 0; background: var(--tone); }
.record-tiles a:hover { background: color-mix(in srgb, var(--tone) 10%, var(--mat-inset)); }
.record-tiles a:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.record-tiles small { color: var(--muted); font-size: var(--fs-xs); font-weight: 600; overflow-wrap: anywhere; }
.record-tiles b { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xl); font-weight: 650; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.record-tiles span { display: flex; flex-wrap: wrap; gap: 0 10px; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.record-tiles i { font-style: normal; }
</style>

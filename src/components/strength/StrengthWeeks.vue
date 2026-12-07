<script setup lang="ts">
/* 每周肌群：组数、容量、生理负荷三样分开看；下面是这段时间练到的肌群和人形。
 * 主练肌群进柱子，辅助参与的只在空心胶囊和人形斜线上。 */
import { computed, ref } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import SwapChart from '../SwapChart.vue';
import MetricInfoButton from '../MetricInfoButton.vue';
import WorkoutMuscleMap from '../workout/WorkoutMuscleMap.vue';
import StrengthMuscleChips, { type MuscleChip } from '../workout/strength/StrengthMuscleChips.vue';
import { useStrengthText } from './strength.i18n';
import { useMessages } from '../../i18n';
import { resolveStrengthMuscleLabel, strengthCatalogMessages } from '../../lib/strengthCatalog.i18n';
import { groupShapeKeys } from '../../lib/anatomy/zeppMuscles';
import { muscleFigure, muscleTotals, type WeekKind } from '../../lib/strength/progress';
import { weekOption } from '../../lib/strength/charts';
import { volumeUnitFor } from '../../lib/strengthFormat';
import { chartPalette } from '../../lib/echartsSetup';
import { metricColor, muscleColor } from '../../lib/metricTone';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatNumber } from '../../lib/format';
import { bodyMassUnitLabel } from '../../lib/units';
import { announceChartSwap } from '../../lib/chartSwap';
import type { StrengthProgress, StrengthWeek } from '../../types';

const props = defineProps<{ progress: StrengthProgress }>();
const t = useStrengthText();
const catalog = useMessages(strengthCatalogMessages);
const muscle = (group: string) => resolveStrengthMuscleLabel(group, catalog.value) ?? group;

const kind = ref<WeekKind>('sets');
const kinds = computed(() => (['sets', 'volume', 'load'] as const).map((value) => ({ value, label: t.value.weekKind[value] })));
/* 组数 / 容量 / 负荷：柱子交叉溶解成另一样，不是一下换掉。 */
const pickKind = (value: WeekKind) => { if (value === kind.value) return; announceChartSwap(0, 0); kind.value = value; };
const unit = computed(() => volumeUnitFor(props.progress.exercises.map((one) => one.weightUnit), bodyMassUnitLabel() === 'lb' ? 'lb' : 'kg'));
const totals = computed(() => muscleTotals(props.progress.weeks));
const trained = computed(() => totals.value.filter((total) => total.sets > 0));

const day = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));
const number = (value: number) => formatNumber(value, { maximumFractionDigits: 0 });
const notes = (week: StrengthWeek): string[] => [
  ...(kind.value !== 'load' && week.sessionsWithoutSets ? [t.value.weekMissing(week.sessionsWithoutSets)] : []),
  ...(week.partial ? [t.value.weekPartial] : []),
];
const hasValues = computed(() => props.progress.weeks.some((week) => (kind.value === 'load'
  ? week.trainingLoad !== null
  : week.muscles.some((one) => (kind.value === 'sets' ? one.sets > 0 : one.volumeKg !== null)))));
const option = computed(() => {
  if (!hasValues.value) return null;
  const { weeks } = props.progress;
  return weekOption(weeks, trained.value.map((total) => total.muscleGroup), kind.value, {
    palette: chartPalette.value, day, muscle, color: muscleColor, loadColor: metricColor('training_load'), unit: unit.value, notes,
    value: (what, value) => (what === 'sets' ? t.value.sets(value)
      : what === 'volume' ? `${number(value)} ${unit.value}`
        : t.value.loadSessions(number(value), weeks.find((week) => week.trainingLoad === value)?.trainingLoadSessions ?? 1)),
  });
});

const chip = (group: string, sets: number): MuscleChip => ({ key: group, label: muscle(group), sets, color: muscleColor(group) });
const primary = computed(() => trained.value.map((total) => chip(total.muscleGroup, total.sets)));
const secondary = computed(() => totals.value.filter((total) => total.secondarySets > 0)
  .sort((a, b) => b.secondarySets - a.secondarySets).map((total) => chip(total.muscleGroup, total.secondarySets)));
const figure = computed(() => muscleFigure(totals.value));

/* 胶囊和人形互相亮：停着优先，点一下钉住。 */
const hover = ref<string | null>(null);
const pinned = ref<string | null>(null);
const hoverShape = ref<string | null>(null);
const focus = computed(() => hover.value ?? pinned.value);
const shapes = computed(() => (focus.value ? new Set(groupShapeKeys(focus.value)) : null));
const lit = computed<ReadonlySet<string>>(() => {
  if (hoverShape.value) return new Set(totals.value.map((total) => total.muscleGroup).filter((group) => groupShapeKeys(group).includes(hoverShape.value!)));
  return new Set(focus.value ? [focus.value] : []);
});
const pin = (group: string) => { pinned.value = pinned.value === group ? null : group; };
const unknown = computed(() => props.progress.coverage.setsWithoutMuscle);
</script>

<template>
  <section class="weeks" aria-labelledby="strength-weeks-title">
    <header class="weeks-head">
      <h3 id="strength-weeks-title">{{ t.weeksTitle }}<MetricInfoButton metric="strength_weeks" :label="t.weeksTitle" /></h3>
      <SegmentTrack compact :items="kinds" :model-value="kind" :aria-label="t.weekKindAria" @update:model-value="pickKind" />
    </header>
    <!-- 左边柱子和肌群胶囊上下叠，右边人形和它们一样高：不在胶囊下面空出一大块。 -->
    <div :class="['weeks-body', { 'has-figure': totals.length }]">
      <div class="weeks-main">
        <SwapChart v-if="option" class="weeks-chart" :option="option" :aria-label="t.weeksAria(t.weekKind[kind])" />
        <p v-else class="weeks-empty">{{ t.emptyRange }}</p>
        <StrengthMuscleChips
          v-if="totals.length"
          :primary="primary" :secondary="secondary" :lit="lit" :focused="!!focus || !!hoverShape"
          :sets-count="t.sets" :secondary-label="t.secondary" :label="t.chipsAria" @hover="hover = $event" @pin="pin"
        />
      </div>
      <WorkoutMuscleMap
        v-if="totals.length"
        class="weeks-figure" :load="figure" :active-row="null" :active-shape="hoverShape" :active-shapes="hoverShape ? null : shapes"
        @hover-shape="hoverShape = $event" @pin-shape="pinned = null"
      />
    </div>
    <p v-if="unknown" class="weeks-note">{{ t.unknownMuscle(unknown) }}</p>
  </section>
</template>

<style scoped>
.weeks { display: grid; gap: var(--space-3); min-width: 0; padding-top: var(--space-4); border-top: 1px solid var(--mat-line); }
.weeks-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px var(--space-4); }
.weeks-head h3 { display: inline-flex; align-items: center; gap: 8px; margin: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.weeks-chart { width: 100%; height: 230px; }
.weeks-empty { margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.weeks-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); align-items: stretch; }
.weeks-body.has-figure { grid-template-columns: minmax(0, 1fr) minmax(220px, 300px); }
.weeks-main { display: grid; align-content: start; gap: var(--space-3); min-width: 0; }
.weeks-figure { display: grid; align-content: center; padding: 12px 8px 10px; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.weeks-note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); }
@container (max-width: 680px) { .weeks-body.has-figure { grid-template-columns: minmax(0, 1fr); } }
</style>

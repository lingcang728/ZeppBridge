<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useFirstLoad } from '../composables/useFirstLoad';
import Icon from './Icon.vue';
import SkeletonBlock from './SkeletonBlock.vue';
import SegmentTrack from './SegmentTrack.vue';
import CapsuleWheel from './CapsuleWheel.vue';
import SwapChart from './SwapChart.vue';
import { hrZoneColor } from '../lib/metricTone';
import { chartPalette } from '../lib/echartsSetup';
import { displayDateTimeFormatter } from '../lib/dateTime';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { heartRateZonesQuery } from '../lib/pageQueries';
import { cached, peek } from '../lib/readCache';
import { afterMotion } from '../lib/motion/budget';
import { createLoadSeq } from '../lib/loadSeq';
import type { HeartRateBasis, HeartRateZoneOptions } from '../types';
import { useMessages } from '../i18n';
import { ownShort } from '../lib/shortLabel';
import { heartRateZonePickerMessages as messages } from './HeartRateZonePicker.i18n';

const t = useMessages(messages);

const kindLabel = (kind: string): string =>
  (t.value.kind as Record<string, string | undefined>)[kind] ?? kind;

type ModelCopy = { label: string; short?: string; formula: string };
type BasisCopy = { label: string; note: string };

const modelCopy = (id: string): ModelCopy | undefined =>
  (t.value.model as Record<string, ModelCopy | undefined>)[id];
const basisCopy = (id: string): BasisCopy | undefined =>
  (t.value.basis as Record<string, BasisCopy | undefined>)[id];

/** 后端认识而界面还不认识的模型／基准：退回它那份中文，别显示空白。 */
const modelLabel = (id: string, fallback: string): string => modelCopy(id)?.label ?? fallback;
const modelFormula = (id: string, fallback: string): string => modelCopy(id)?.formula ?? fallback;
const basisLabel = (basis: HeartRateBasis): string => basisCopy(basis.id)?.label ?? basis.label;
const basisNote = (basis: HeartRateBasis): string => {
  if (basis.id === 'computed_resting') {
    return basis.noteCount ? t.value.computedRestingNote(basis.noteCount) : (basis.note ?? '');
  }
  return basisCopy(basis.id)?.note || (basis.note ?? '');
};

/** 区间名按算法分两套：阈值模型的五个区间和百分比模型不是一回事。 */
const zoneName = (modelId: string, zone: number): string => {
  const names = modelId === 'lactate_threshold' ? t.value.thresholdBands : t.value.percentBands;
  return names[zone - 1] ?? '';
};

const props = defineProps<{ days: number; revision: number }>();

const options = ref<HeartRateZoneOptions | null>(null);
const loading = ref(true);
// 训练页的预加载连这张卡一起读好了（lib/pageQueries.ts）：第一帧就是它，不放骨架。
const preloaded = isDesktop() ? peek(heartRateZonesQuery(props.days)) : null;
if (preloaded) {
  options.value = preloaded.value;
  loading.value = false;
}
const initialLoading = useFirstLoad(loading);
const saving = ref(false);
const error = ref<string | null>(null);
const loadSeq = createLoadSeq();

const preference = computed(() => options.value?.preference ?? {});
const models = computed(() => options.value?.models ?? []);
/* 三种算法是一枚可拖动的胶囊（和全应用「从几项里挑一个」同一种控件），不再是三块贴片。
   没选过时停在第一项上但不算选中：拨一下才保存。 */
// 放不下时退到短名（SegmentTrack 的回退梯子）：法语、意大利语的三个全名在 1040 宽下排不进一行。
const modelItems = computed(() => models.value.map((model) => ({ value: model.id, label: modelLabel(model.id, model.label), short: ownShort(messages, (tree) => (tree.model as Record<string, ModelCopy | undefined>)[model.id]?.short) })));
const focusedModel = ref<string | null>(null);
const shownModel = computed(() => models.value.find((model) => model.id === (focusedModel.value ?? preference.value.model))
  ?? models.value[0] ?? null);
const onModelPick = (value: string | number) => {
  const id = String(value);
  focusedModel.value = id;
  const model = models.value.find((entry) => entry.id === id);
  if (model?.available) chooseModel(id);
};
/** 区间条的颜色：Z1 冷 → Z5 热，和运动详情、运动列表的 Zn 同一套（lib/metricTone.ts 的 hrZoneColor）。 */
const zoneTone = (zone: number) => hrZoneColor(zone);
const bases = computed(() => options.value?.bases ?? []);
const report = computed(() => options.value?.report ?? null);

const selectedModel = computed(() =>
  models.value.find((model) => model.id === preference.value.model) ?? null);

/** Which basis slots the chosen model needs, and the candidates for each. */
const basisSlots = computed(() => {
  const model = selectedModel.value;
  if (!model) return [];
  return model.requires.map((kind) => ({
    kind,
    label: kindLabel(kind),
    chosen:
      kind === 'max_hr'
        ? preference.value.maxBasis ?? null
        : kind === 'resting_hr'
          ? preference.value.restingBasis ?? null
          : preference.value.thresholdBasis ?? null,
    candidates: bases.value.filter((basis) => basis.kind === kind),
  }));
});
/** 依据的选项：读数 + 名字放进玻璃分段 / 滚轮（审计 A3，2026-10-07；以前是一张张卡片式的行）。 */
const basisItems = (candidates: HeartRateBasis[]) => candidates.map((basis) => ({
  value: basis.id, label: `${Math.round(basis.value)} ${basis.unit} · ${basisLabel(basis)}`, title: basisSummary(basis) || undefined,
}));
const chosenOf = (slot: { chosen: string | null; candidates: HeartRateBasis[] }) => slot.candidates.find((basis) => basis.id === slot.chosen) ?? null;

const unavailableReason = (requires: string[]): string => {
  const missing = requires
    .filter((kind) => !bases.value.some((basis) => basis.kind === kind))
    .map(kindLabel);
  return missing.length ? t.value.missingBases(missing.join(t.value.basesSeparator)) : '';
};

const load = async () => {
  const seq = loadSeq.next();
  loading.value = true;
  error.value = null;
  if (!isDesktop()) {
    if (!loadSeq.isCurrent(seq)) return;
    options.value = null;
    loading.value = false;
    return;
  }
  try {
    const next = await cached(heartRateZonesQuery(props.days));
    if (!loadSeq.isCurrent(seq)) return;
    options.value = next;
  } catch (cause) {
    if (!loadSeq.isCurrent(seq)) return;
    options.value = null;
    error.value = toUserMessage(cause, t.value.zonesUnavailable);
  } finally {
    if (loadSeq.isCurrent(seq)) loading.value = false;
  }
};

const save = async (next: {
  model?: string | null;
  maxBasis?: string | null;
  restingBasis?: string | null;
  thresholdBasis?: string | null;
}) => {
  if (!isDesktop()) return;
  saving.value = true;
  error.value = null;
  try {
    options.value = await backend.setHeartRateZonePreference(
      { ...preference.value, ...next },
      props.days,
    );
  } catch (cause) {
    error.value = toUserMessage(cause, t.value.saveFailed);
  } finally {
    saving.value = false;
  }
};

/**
 * Switching model clears the basis slots the new model does not use.
 *
 * Carrying a stale threshold choice into the reserve model would leave the
 * stored preference describing a combination the user never picked.
 */
const chooseModel = (id: string) => {
  const model = models.value.find((item) => item.id === id);
  if (!model) return;
  void save({
    model: id,
    maxBasis: model.requires.includes('max_hr') ? preference.value.maxBasis ?? null : null,
    restingBasis: model.requires.includes('resting_hr') ? preference.value.restingBasis ?? null : null,
    thresholdBasis: model.requires.includes('threshold_hr')
      ? preference.value.thresholdBasis ?? null
      : null,
  });
};

const chooseBasis = (kind: string, id: string) => {
  if (kind === 'max_hr') void save({ maxBasis: id });
  else if (kind === 'resting_hr') void save({ restingBasis: id });
  else void save({ thresholdBasis: id });
};

const clearChoice = () => void save({
  model: null,
  maxBasis: null,
  restingBasis: null,
  thresholdBasis: null,
});

const basisSummary = (basis: HeartRateBasis): string => basis.measuredAt ?? '';

const duration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return t.value.zeroMinutes;
  const total = Math.round(seconds / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours > 0 ? t.value.durationHours(hours, minutes) : t.value.durationMinutes(minutes);
};

const peakSeconds = computed(() =>
  Math.max(1, ...(report.value?.zones ?? []).map((zone) => zone.seconds)));

const measuredSeconds = computed(() => {
  const current = report.value;
  if (!current) return 0;
  return current.zones.reduce((total, zone) => total + zone.seconds, 0)
    + current.belowZone1Seconds
    + current.aboveZone5Seconds;
});

/* 每周各区间时长：按上面选的这套模型（不是手表随运动下发的那套），跟着页面范围走。
   窗口里每一周都占一格：没练的那周是空的，不跳过（横轴就是时间）。 */
const DAY_MS = 86_400_000;
const mondayOf = (date: Date) => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const weeklyOption = computed(() => {
  const current = report.value;
  const weeks = current?.weeks ?? [];
  if (!current || !weeks.some((week) => week.seconds.some((s) => s > 0))) return null;
  const byStart = new Map(weeks.map((week) => [week.weekStart, week.seconds]));
  const last = mondayOf(new Date());
  const starts: string[] = [];
  // 从窗口第一天所在的那周一起，按日历一周一周往后数（夏令时那周不会偏到周日）。
  for (let d = mondayOf(new Date(Date.now() - (current.windowDays - 1) * DAY_MS)); d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) starts.push(isoDay(d));
  const label = displayDateTimeFormatter({ month: 'numeric', day: 'numeric' });
  const labelOf = (start: string) => label.format(new Date(`${start}T12:00:00`));
  const palette = chartPalette.value;
  const hours = (s: number) => Math.round((s / 3600) * 100) / 100;
  return {
    animation: false,
    grid: { left: 4, right: 8, top: 10, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: Array<{ dataIndex: number }>) => {
        const index = Array.isArray(params) ? params[0]?.dataIndex : undefined;
        if (typeof index !== 'number') return '';
        const seconds = byStart.get(starts[index]!) ?? [];
        const rows = current.zones.map((zone, i) => `<span style="color:${zoneTone(zone.zone)}">●</span> Z${zone.zone}　<b>${duration(seconds[i] ?? 0)}</b>`);
        return [t.value.weekOf(labelOf(starts[index]!)), ...rows].join('<br>');
      },
    },
    xAxis: { type: 'category', data: starts.map(labelOf), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { fontSize: 12, color: palette.axis, hideOverlap: true } },
    yAxis: { type: 'value', splitNumber: 3, axisLabel: { fontSize: 12, color: palette.axis, formatter: (value: number) => `${value}h` }, splitLine: { lineStyle: { color: palette.gridSoft, type: 'dashed' } } },
    series: current.zones.map((zone, i) => ({
      name: `Z${zone.zone}`,
      type: 'bar',
      stack: 'zones',
      barMaxWidth: 18,
      itemStyle: { color: zoneTone(zone.zone), borderRadius: i === current.zones.length - 1 ? [3, 3, 0, 0] : 0 },
      data: starts.map((start) => hours(byStart.get(start)?.[i] ?? 0)),
    })),
  };
});

// 第一帧用的是先前读好的：重读等形变放完再做（lib/motion/budget.ts）。
onMounted(() => { if (preloaded) afterMotion(() => { void load(); }); else void load(); });
watch(() => props.days, () => { void load(); });
watch(() => props.revision, () => { void load(); });
</script>

<template>
  <section class="zone-card" aria-labelledby="zone-title">
    <header class="zone-head">
      <div>
        <h2 id="zone-title">{{ t.title }}</h2>
        <p class="zone-intro">{{ t.lead }}</p>
      </div>
      <button v-if="preference.model" class="pill-button quiet" type="button" :disabled="saving" @click="clearChoice">
        <Icon name="undo" :size="13" />{{ t.clearChoice }}
      </button>
    </header>

    <p v-if="error" class="zone-alert" role="alert"><Icon name="warning" :size="14" />{{ error }}</p>

    <SkeletonBlock v-if="initialLoading" height="220px" />
    <p v-else-if="!isDesktop()" class="zone-empty">{{ t.desktopOnly }}</p>
    <p v-else-if="!bases.length" class="zone-empty">{{ t.noBases }}</p>

    <template v-else>
      <!-- 结果在前（U16）：选过算法和基准的人一进来先看到区间和时长；怎么算的收进下面的「算法与基准」，
           还没选齐时它默认展开。 -->
      <template v-if="report">
        <div class="zone-summary">
          <span>{{ modelLabel(report.model, report.modelLabel) }}</span>
          <span class="zone-window">{{ t.window(report.windowDays, duration(measuredSeconds)) }}</span>
        </div>
        <ul class="zone-list">
          <li v-for="zone in report.zones" :key="zone.zone">
            <span class="zone-name"><b :style="{ background: zoneTone(zone.zone) }">Z{{ zone.zone }}</b>{{ zoneName(report.model, zone.zone) || zone.label }}</span>
            <span class="zone-range">{{ zone.minBpm }}–{{ zone.maxBpm }}</span>
            <span class="zone-bar"><i :style="{ width: `${Math.round((zone.seconds / peakSeconds) * 100)}%`, background: zoneTone(zone.zone) }"></i></span>
            <span class="zone-time">{{ duration(zone.seconds) }}</span>
          </li>
        </ul>
        <p class="zone-outside">
          {{ t.outside(duration(report.belowZone1Seconds), duration(report.aboveZone5Seconds)) }}
        </p>
        <p class="zone-formula">
          {{ t.formulaNote(
            modelFormula(report.model, report.formula),
            report.bases.map((basis) => `${basisLabel(basis)} ${Math.round(basis.value)}`).join(' · '),
          ) }}
        </p>
        <div v-if="weeklyOption" class="zone-weekly">
          <p class="zone-weekly-head"><span>{{ t.weeklyTitle }}</span><em>{{ modelLabel(report.model, report.modelLabel) }}</em></p>
          <SwapChart class="zone-weekly-chart" :option="weeklyOption" :aria-label="t.weeklyAria(modelLabel(report.model, report.modelLabel))" />
        </div>
      </template>
      <p v-else-if="!preference.model" class="zone-empty">{{ t.pickModelFirst }}</p>
      <p v-else class="zone-empty">{{ t.pickBasesNext }}</p>

      <details class="zone-setup" :open="!report">
        <summary>{{ t.setupSummary }}</summary>
        <p class="zone-intro">{{ t.intro }}</p>
      <p class="group-label">{{ t.modelGroup }}</p>
      <SegmentTrack class="model-track" :items="modelItems" :model-value="shownModel?.id ?? ''" :disabled="saving"
        :aria-label="t.modelAria" @update:model-value="onModelPick" />
      <p v-if="shownModel" class="model-line">
        <span class="model-formula">{{ modelFormula(shownModel.id, shownModel.formula) }}</span>
        <span class="model-bands">{{ shownModel.bands.map((band) => `${Math.round(band.lowPercent * 100)}–${Math.round(band.highPercent * 100)}%`).join(' · ') }}</span>
        <span v-if="!shownModel.available" class="model-missing">{{ unavailableReason(shownModel.requires) }}</span>
      </p>

      <template v-if="selectedModel">
        <div v-for="slot in basisSlots" :key="slot.kind" class="basis-block">
          <p class="group-label">{{ slot.label }}</p>
          <SegmentTrack v-if="slot.candidates.length <= 5" class="basis-track" :items="basisItems(slot.candidates)" :model-value="slot.chosen ?? ''" :disabled="saving"
            :aria-label="slot.label" @update:model-value="chooseBasis(slot.kind, String($event))" />
          <CapsuleWheel v-else :span="320" :items="basisItems(slot.candidates)" :model-value="slot.chosen ?? slot.candidates[0]!.id" :disabled="saving"
            :aria-label="slot.label" @update:model-value="chooseBasis(slot.kind, String($event))" />
          <p v-if="chosenOf(slot)" class="basis-line">
            <span v-if="basisSummary(chosenOf(slot)!)" class="basis-source">{{ basisSummary(chosenOf(slot)!) }}</span>
            <span v-if="basisNote(chosenOf(slot)!)" class="basis-note">{{ basisNote(chosenOf(slot)!) }}</span>
          </p>
        </div>
      </template>
      </details>
    </template>
  </section>
</template>

<style scoped>
/* 与其他卡同一种有厚度的板：不描边、大圆角。选项不再是一格格有硬边的贴片，
   而是胶囊 + 淡底的行；区间表按列等宽对齐，数字列右对齐。 */
.zone-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-3);
  align-content: start;
  min-width: 0;
  padding: 20px 24px 18px;
  border-radius: var(--radius-lg);
  background: var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
}
.zone-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-4); }
.zone-head h2 { margin: 0 0 4px; color: var(--ink); font-size: var(--fs-xl); font-weight: 700; }
.zone-head .pill-button { flex: 0 0 auto; min-height: 32px; padding: 0 14px; font-size: var(--fs-xs); }
.zone-intro { margin: 0; max-width: 68ch; color: var(--muted); font-size: var(--fs-sm); line-height: 1.7; }
.zone-setup { display: grid; gap: 8px; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--mat-line); }
.zone-setup > summary { width: fit-content; min-height: 28px; color: var(--muted); font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
.zone-setup > summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
.zone-setup[open] { gap: 10px; }
.zone-alert { display: flex; align-items: center; gap: var(--space-2); margin: 0; color: var(--danger); font-size: var(--fs-sm); }
.zone-empty { margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.group-label { margin: 6px 0 0; color: var(--subtle); font-size: var(--fs-xs); font-weight: 600; }

.model-track { justify-self: start; max-width: 100%; }
.model-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; margin: 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; }
.model-bands { color: var(--subtle); font-variant-numeric: tabular-nums; }
.model-missing { color: var(--warning); }

.basis-block { display: grid; gap: var(--space-2); }
.basis-track { max-width: 100%; }
.basis-line { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 6px 4px 0; }
.basis-source { color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.basis-note { color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; }

.zone-summary { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-3); margin-top: 6px; color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.zone-window { color: var(--subtle); font-size: var(--fs-xs); font-weight: 400; }
/* 四列：区间名 | 心率范围 | 条 | 时长。列宽定在列表上、各行用 subgrid 共用，五行上下对齐；
   名字和时长列按最长的那行撑开（波兰语「2 godz. 35 min」、「Spalanie tłuszczu」放不进原来的 112 / 128px 定宽）。 */
.zone-list {
  display: grid;
  grid-template-columns: minmax(128px, max-content) 92px minmax(60px, 1fr) minmax(88px, max-content);
  gap: 10px var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.zone-list li {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  font-size: var(--fs-sm);
}
.zone-name { display: inline-flex; align-items: center; gap: 8px; color: var(--ink); white-space: nowrap; }
.zone-name b { display: inline-grid; min-width: 30px; height: 22px; place-items: center; border-radius: 999px; color: #0B0D10; font-size: var(--fs-2xs); font-weight: 800; }
.zone-range, .zone-time { color: var(--muted); font-family: var(--font-num); font-variant-numeric: tabular-nums; }
.zone-time { text-align: right; white-space: nowrap; }
.zone-bar { height: 10px; overflow: hidden; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.zone-bar i { display: block; height: 100%; border-radius: 999px; }
.zone-outside, .zone-formula { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.7; }
.zone-weekly { display: grid; gap: 6px; min-width: 0; margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--mat-line); }
.zone-weekly-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; margin: 0; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.zone-weekly-head em { color: var(--subtle); font-size: var(--fs-xs); font-style: normal; font-weight: 500; }
.zone-weekly-chart { width: 100%; height: 180px; }
@media (max-width: 720px) {
  .zone-card { padding: var(--space-4); }
  .zone-head, .zone-summary { flex-wrap: wrap; gap: 8px 16px; }
  .zone-list { grid-template-columns: minmax(0, 1fr) auto; }
  .zone-bar, .zone-range { display: none; }
}
</style>

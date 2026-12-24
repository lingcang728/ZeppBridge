<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useLifeEvents } from '../composables/useLifeEvents';
import { useQueuedOption } from '../composables/useQueuedOption';
import { eventChartTone, layoutEpochLabels, validEventDate, overlapsEvent } from '../lib/lifeEvents';
const { open: openEvent, events: lifeEvents, chipFocus, chartFocus, ensureLoaded } = useLifeEvents();
ensureLoaded();
/* 指针吸到有事件的那天 → 页头那枚胶囊亮起（反方向见 focusBands）；点一下打开那件事。
   正指着曲线上的点时，点一下是给那天记一件事。 */
const eventsOn = (date: string) => lifeEvents.value.filter((event) => overlapsEvent(event, date, date));
const eventOn = (date: string) => { const list = eventsOn(date); return list.find((event) => !event.epoch) ?? null; };
const chartHover = (index: number | null) => {
  const date = index === null ? undefined : axisDates.value[index];
  chartFocus.value = (date && eventOn(date)?.id) || null;
};
const chartClick = ({ name }: HoverParam) => {
  const event = eventOn(name);
  if (event) openEvent(event);
  else if (validEventDate(name)) openEvent(undefined, name);
};
import type { HoverParam } from '../lib/chartHover';
import { chartPalette } from '../lib/echartsSetup';
import { chartFontFamily } from '../lib/echartsTheme';
import { formatDay, formatMetric } from '../lib/format';
import { buildSeriesOption, coverageLabel } from '../lib/metricSeries';
import { rangeLabel, type RangeDays } from '../lib/rangeOptions';
import { useTrendRange } from '../composables/useTrendRange';
import SwapChart from './SwapChart.vue';
import AskAiButton from './ask/AskAiButton.vue';
import BaselineTag from './ask/BaselineTag.vue';
import UsualRange from './ask/UsualRange.vue';
import MetricInfoButton from './MetricInfoButton.vue';
import PickDaysButton from './cards/PickDaysButton.vue';
import { vAvoid } from '../lib/motion/avoid';
import type { MetricSeries } from '../types';
import { defineMessages, useMessages } from '../i18n';

const messages = defineMessages(
  {
    widened: (asked: string, shown: string) => `${asked}内记录不足 · 这里显示 ${shown}`,
    trendAria: (label: string) => `${label}趋势曲线`,
    onlyOneDay: '这段范围只有 1 天记录，画不出趋势。',
    defaultEmpty: '同步后展示这项指标的趋势。',
    average: '平均',
    minimum: '最低',
    maximum: '最高',
  },
  {
    widened: (asked: string, shown: string) => `Too few records in ${asked} · showing ${shown}`,
    trendAria: (label: string) => `${label} trend line`,
    onlyOneDay: 'Only one day of data in this range — no trend to draw yet.',
    defaultEmpty: 'Trend appears here after a sync.',
    average: 'Avg',
    minimum: 'Min',
    maximum: 'Max',
  },
  {
    widened: (asked: string, shown: string) => `Pocos registros en ${asked} · mostrando ${shown}`,
    trendAria: (label: string) => `Línea de tendencia de ${label}`,
    onlyOneDay: 'Solo hay 1 día de datos en este rango; no hay tendencia que trazar.',
    defaultEmpty: 'Esta métrica muestra su tendencia una vez sincronizada.',
    average: 'Prom.',
    minimum: 'Mín.',
    maximum: 'Máx.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/MetricTrendCard',
);
const t = useMessages(messages);
/** 右上角那排小按钮：指针靠近时微微被吸过去。 */
const ACTIONS_AVOID = { mode: 'attract', radius: 44, max: 3, selector: '.trend-actions > button' } as const;

/** 事件名是用户自己写的，进 tooltip 的 HTML 前转义。 */
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/* 纪元名要按真实字宽排位（layoutEpochLabels），所以记着卡片的宽度（取整到 8px，拖窗口时不至于每像素重排一次）。 */
const card = ref<HTMLElement | null>(null);
const cardWidth = ref(0);
/** 图上写不写纪元（名字和底色）。 */
const showEpochs = computed(() => !props.quietEpochs && cardWidth.value >= EPOCH_MIN_CARD_PX);
let resize: ResizeObserver | null = null;
onMounted(() => {
  if (!card.value || typeof ResizeObserver !== 'function') return;
  resize = new ResizeObserver(([entry]) => { cardWidth.value = Math.round(entry.contentRect.width / 8) * 8; });
  resize.observe(card.value);
});
onBeforeUnmount(() => resize?.disconnect());
const EPOCH_FONT_PX = 13;
/** 图区上沿外每行纪元名占的高。 */
const EPOCH_LANE_PX = 18;
/** 卡宽到这个数才在图上写纪元名。一排几张小卡时不写：同一句话一页重复十几遍，页头那排胶囊和悬停读数里已经有了。 */
const EPOCH_MIN_CARD_PX = 640;
let measureContext: CanvasRenderingContext2D | null = null;
const measureEpoch = (text: string): number => {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) return text.length * EPOCH_FONT_PX;
  measureContext.font = `${EPOCH_FONT_PX}px ${chartFontFamily}`;
  // 画布里的字距和量出来的略有出入，多留一点：给宽了无妨（上限是区带本身），给窄了 ECharts 会把整句截成省略号。
  return measureContext.measureText(text).width * 1.1 + 2;
};

const props = withDefaults(defineProps<{
  label: string;
  /**
   * 指标 id（`lib/metricInfo` 的注册表键）：给了就在标题旁放一枚「?」，
   * 三段解释（这是什么 / 这张图展示什么 / 怎么算的与来源）在浮层里。
   * 以前卡头那行一句话说明（hint）就是这三段里的第一段，挪进去了——
   * 同一句话不在卡上和浮层里各排一遍。
   */
  info?: string;
  series?: MetricSeries | null;
  color: string;
  unit?: string;
  decimals?: number;
  /** Draw the day's measured spread behind the line. */
  showSpread?: boolean;
  /** Render a value for display; defaults to a fixed-decimal number. */
  format?: (value: number) => string;
  /**
   * 库里的单位 → 显示单位（距离米 → 公里 / 英里，体重千克 → 磅）。曲线由页面换算好再传进来，
   * 但基线标签、「平时范围」、挑几天这三处按指标名自己去后端取数，拿到的是库里的单位，要在这里换一次
   * （2026-11-15 用户截图：距离卡「比平时高 6,457.00 公里」——米当成了公里）。
   */
  convert?: (value: number) => number;
  /** One short qualitative line under the value, when the metric has one. */
  band?: string | null;
  /** Shown in place of the chart when nothing has been measured. */
  emptyText?: string;
  /** Bars instead of a line, for values counted per day rather than sampled. */
  chart?: 'line' | 'bar' | 'dot';
  /** Keep the days with no reading on the axis. See `buildSeriesOption`. */
  calendarAxis?: boolean;
  /** 成对读数的下半截（血压的舒张压）：每天画一根从它到主读数的胶囊。 */
  low?: MetricSeries | null;
  /** 这张卡还接住哪几个指标的定位（空格分隔，见 lib/motion/focusTarget.ts）。 */
  focusKeys?: string;
  /** 不在图上写纪元名：和小卡排在一起的宽卡，写了只会把自己的图压矮。 */
  quietEpochs?: boolean;
  /** Leave out the average / min / max row (a card whose chart has more than one series). */
  hideStats?: boolean;
}>(), {
  decimals: 0,
  showSpread: false,
  // 空串表示「用默认文案」。默认值不能直接写成 t.value.defaultEmpty：
  // withDefaults 的默认值在 props 解析时求值，那时还没有组件上下文。
  emptyText: '',
});

/* 空卡只说一句话（U27）：页面给了专门的原因就用它；否则还没同步过这项说「同步后展示」，
   同步过但这段范围没有就说「近 N 天无记录」。覆盖行在空卡上不再重复同一件事。 */
const emptyMessage = computed(() => props.emptyText
  || (props.series ? coverageLabel(props.series) : t.value.defaultEmpty));

// 和概览置顶磁贴同一个格式（千分位跟着界面语言）：同一个数在两处不能一处「1,156」一处「1156」。
const render = computed(() => props.format ?? ((value: number) => formatMetric(value, props.decimals)));
/** 后端按指标名直接给的数（库里的单位）先换算再写。 */
const renderRaw = computed(() => (props.convert ? (value: number) => render.value(props.convert!(value)) : render.value));
const hasPoints = computed(() => (props.series?.points.length ?? 0) > 0);
// One point is a reading, not a trend: show the number and say so rather than
// drawing a one-pixel line that implies a shape.
const hasTrend = computed(() => (props.series?.points.length ?? 0) > 1);
const latest = computed(() => {
  const value = props.series?.latest?.value;
  return typeof value === 'number' && Number.isFinite(value) ? render.value(value) : '—';
});
/** 这个读数是哪天的（今天 / 昨天 / 日期）：跟在数字后面，一眼看得出它是最近一次，不是这段范围的汇总。 */
const latestDay = computed(() => (props.series?.latest?.date ? formatDay(props.series.latest.date) : null));
/** 天天都有记录就不说；缺了才写有几天，别让人把几个点当成整段的趋势。 */
const coverage = computed(() => (props.series && props.series.days_with_data < props.series.window_days ? coverageLabel(props.series) : null));
/* 页面范围里画不出曲线、自动换成了更长一档（lib/metricSeries.ts 的 sliceIndexed）：写明这里是哪一段，
   别让人以为它跟着页面的范围。 */
const range = useTrendRange();
const widened = computed(() => {
  const shown = props.series?.window_days ?? 0;
  if (!hasPoints.value || shown <= range.value) return null;
  return t.value.widened(rangeLabel(range.value as RangeDays), rangeLabel(shown as RangeDays));
});

const stats = computed(() => {
  const series = props.series;
  if (!series || !series.points.length) return [];
  const rows: { label: string; value: string }[] = [];
  if (typeof series.average === 'number') rows.push({ label: t.value.average, value: render.value(series.average) });
  if (typeof series.minimum === 'number') rows.push({ label: t.value.minimum, value: render.value(series.minimum) });
  if (typeof series.maximum === 'number') rows.push({ label: t.value.maximum, value: render.value(series.maximum) });
  return rows;
});

const option = computed(() => {
  const series = props.series;
  if (!series || !hasTrend.value) return null;
  const result = buildSeriesOption(series, {
    color: props.color,
    decimals: props.decimals,
    showSpread: props.showSpread,
    format: render.value,
    unit: props.unit,
    chart: props.chart,
    calendarAxis: props.calendarAxis,
    low: props.low,
  });
  /* 生活事件画成竖向浅色区带（一天的画成一根竖线），颜色跟事件分类走、和页头胶囊同色；点一下打开编辑。
     以前是 9px 无标签的品牌绿圆点，新用户会当成数据点样式（U24）。
     事件名写进悬停浮出的那块读数里（日期、数值下面），不再画在图上：竖线的标签落在画布顶边外，
     字被裁掉一半（比如「模拟：进入半马准备期」）。 */
  const palette = chartPalette.value;
  const axisDates = ((result.xAxis as { data?: string[] }).data ?? []);
  result.hover = { clickable: (param: HoverParam, near: boolean) => near || Boolean(eventOn(param.name)) };
  const areas: unknown[] = [];
  const lines: unknown[] = [];
  const marked: { event: (typeof lifeEvents.value)[number]; color: string }[] = [];
  /* 纪元名先统一排位（两行、不重叠、不超出自己的区带），下面画区带时按序号取。 */
  const axisIndex = new Map(axisDates.map((date, index) => [date, index]));
  const epochSpans = lifeEvents.value.flatMap((event) => {
    if (!event.epoch || !showEpochs.value) return [];
    const covered = axisDates.filter((date) => overlapsEvent(event, date, date));
    if (covered.length < 2) return [];
    return [{ id: event.id, from: axisIndex.get(covered[0]) ?? 0, to: axisIndex.get(covered[covered.length - 1]) ?? 0, text: event.title }];
  });
  const { left, right } = result.grid as { left: number; right: number };
  const plotWidth = Math.max(0, cardWidth.value - left - right);
  const epochSlots = new Map(layoutEpochLabels(epochSpans, axisDates.length, plotWidth, measureEpoch)
    .map((slot, index) => [epochSpans[index].id, slot]));
  /* 纪元名写在图区上沿外面的一两行里（图区往下让出这几行），不压在曲线上：写在区带里面时，
     曲线一走高就和字叠在一起。 */
  const lanesUsed = Math.max(0, ...[...epochSlots.values()].map((slot) => (slot ? slot.lane + 1 : 0)));
  if (lanesUsed) {
    const grid = result.grid as { top?: number };
    grid.top = (grid.top ?? 16) + lanesUsed * EPOCH_LANE_PX;
  }
  for (const event of lifeEvents.value) {
    const covered = axisDates.filter((date) => overlapsEvent(event, date, date));
    // 小卡上不铺纪元：写不下名字的一整片底色只会让曲线发灰，页头那排胶囊里有。
    if (!covered.length || (event.epoch && !showEpochs.value)) continue;
    const color = eventChartTone(event.category, palette);
    marked.push({ event, color });
    const label = { show: false };
    if (covered.length === 1) {
      lines.push({ xAxis: covered[0], name: event.title, label,
        lineStyle: { color, width: 2, type: 'solid', opacity: 0.5 } });
    } else if (event.epoch) {
      /* 纪元（批次 7）：一整段更淡的底色，名字小字写在区带里面的左上角（在画布内，不会被裁）。
         几段纪元挨着时名字分两行排，排不下的不写（见 layoutEpochLabels）。 */
      const slot = epochSlots.get(event.id);
      const named = slot
        ? { show: true, position: [0, -(lanesUsed - slot.lane) * EPOCH_LANE_PX + 2], align: 'left', verticalAlign: 'top', formatter: event.title,
            color: palette.axis, fontSize: EPOCH_FONT_PX, padding: [0, 6, 0, 6], width: slot.width, overflow: 'truncate', ellipsis: '…' }
        : label;
      areas.push([
        { xAxis: covered[0], name: event.title, label: named,
          itemStyle: { color, opacity: 0.07 } },
        { xAxis: covered[covered.length - 1] },
      ]);
    } else {
      areas.push([
        { xAxis: covered[0], name: event.title, label,
          itemStyle: { color, opacity: 0.12 } },
        { xAxis: covered[covered.length - 1] },
      ]);
    }
  }
  const chartSeries = result.series as Array<Record<string, unknown>>;
  const last = chartSeries[chartSeries.length - 1];
  if (areas.length) Object.assign(last, { markArea: { silent: true, data: areas } });
  if (lines.length) Object.assign(last, { markLine: { silent: true, symbol: 'none', data: lines } });
  const tooltip = result.tooltip as { formatter?: (params: Array<{ axisValue: string }>) => string; } | undefined;
  const base = tooltip?.formatter;
  if (tooltip && base && marked.length) {
    tooltip.formatter = (params) => {
      const text = base(params);
      const day = Array.isArray(params) ? params[0]?.axisValue : undefined;
      if (!text || !day) return text;
      const names = marked.filter(({ event }) => overlapsEvent(event, day, day))
        .map(({ event, color }) => `<br><span style="display:inline-block;width:7px;height:11px;margin-right:6px;border-radius:2px;background:${color};vertical-align:-1px"></span>${escapeHtml(event.title)}`);
      return text + names.join('');
    };
  }
  return result;
});
/* 切范围时十来张图同时换数据：排队，一帧只换一张（见 useQueuedOption）。 */
const shownOption = useQueuedOption(option);
const axisDates = computed(() => (shownOption.value?.xAxis as { data?: string[] } | undefined)?.data ?? []);
/** 页头指着的那枚事件胶囊在图上点亮（悬停层里画，不重画图）。 */
const focusBands = computed(() => {
  const event = lifeEvents.value.find((item) => item.id === chipFocus.value);
  const covered = event ? axisDates.value.filter((date) => overlapsEvent(event, date, date)) : [];
  if (!event || !covered.length) return [];
  return [{ from: covered[0]!, to: covered[covered.length - 1]!, color: `color-mix(in srgb, ${eventChartTone(event.category, chartPalette.value)} 28%, transparent)` }];
});
</script>

<template>
  <!-- 四块自上而下：卡头（标题 / 最新读数）、覆盖说明、曲线、统计。
       卡片是父网格的 subgrid，同一行几张卡的这四块各自对齐（见 material.css 的 .trend-grid）。
       以前标题和说明挤在左边、最新读数占着右上角：葡语这种长标题被压成一列一个词竖着排，
       右边却空着一大块。现在标题独占一行、读数在它下面；解释挪进了标题旁的「?」浮层。 -->
  <section ref="card" class="trend-card" :style="{ '--tone': color }" :aria-label="label" :data-focus-key="series?.metric" :data-focus-keys="focusKeys">
    <header v-avoid="ACTIONS_AVOID" class="trend-head">
      <!-- 标题在左，放不下折成两行（收缩压和舒张压只差后半截，截掉就分不清）；
           三枚图标（?、挑日子、问 AI）永远锁在第一行右边。 -->
      <div class="trend-top">
        <strong class="trend-title" :title="label">{{ label }}</strong>
        <span class="trend-actions"><MetricInfoButton v-if="info" :metric="info" :label="label" /><PickDaysButton :metric="series?.metric" :label="label" :tint="color" :format="renderRaw" :unit="unit" /><AskAiButton :metric="series?.metric" :label="label" /></span>
      </div>
      <!-- 这个大数字是**最近一次读数**，不是这个范围的汇总，所以切 7 天 / 1 个月
           / 6 个月时它本来就不该变（最近一次还是同一次）。后面写明是哪天的；
           跟着范围变的是下面的平均/最低/最高。 -->
      <span class="trend-latest">
        <slot name="latest">
          <strong>{{ latest }}</strong>
          <small v-if="unit">{{ unit }}</small>
        </slot>
        <span v-if="latestDay" class="trend-day">{{ latestDay }}</span>
        <!-- 「比平时高 / 低」说的是这个读数，跟在它后面（只和自己比，精修批次 6）。 -->
        <BaselineTag v-if="!low" class="trend-baseline" :metric="series?.metric" :format="renderRaw" :unit="unit" />
      </span>
    </header>

    <!-- 悬停读数只在图上浮出的那块里（日期、数值、当天的生活事件）。以前这一行还会叠一份同样的
         「9/20：110 克」，两处说同一件事。 -->
    <p class="trend-meta">
      <span v-if="widened" class="trend-widened">{{ widened }}</span>
      <span v-if="hasPoints && coverage">{{ coverage }}</span>
      <span v-if="band" class="trend-band">{{ band }}</span>
      <slot name="meta"><UsualRange range-only :metric="series?.metric" :format="renderRaw" /></slot>
    </p>

    <div v-if="$slots.chart" class="trend-slot"><slot name="chart" /></div>
    <SwapChart
      v-else-if="shownOption"
      class="trend-chart"
      :option="shownOption"
      :aria-label="t.trendAria(label)"
      :focus-bands="focusBands"
      @click="chartClick"
      @axis="chartHover"
    />
    <p v-else-if="hasPoints" class="trend-empty">{{ t.onlyOneDay }}</p>
    <p v-else class="trend-empty">{{ emptyMessage }}</p>


    <!-- 统计一行横排（平均 · 最低 · 最高），单位只在末尾写一次（第三轮 B7）：以前每个数后面都跟着单位，
         VO₂max 的「ml/kg/min」把这一行撑成三行，同一行别的卡底下空出一截。放不下才折。
         单位紧跟最后一个数（和它不拆行）：以前被推到这一行的最右端，离数字隔着半张卡。 -->
    <slot v-if="$slots.stats && hasPoints" name="stats" />
    <dl v-else-if="stats.length && !hideStats" class="trend-stats">
      <div v-for="(row, index) in stats" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}<small v-if="unit && index === stats.length - 1" class="trend-stats-unit">{{ unit }}</small></dd>
      </div>
    </dl>
    <!-- 没有统计也占住第四行：subgrid 要求每张卡的行数一样。 -->
    <span v-else class="trend-stats-empty" aria-hidden="true"></span>
  </section>
</template>

<style scoped>
/* 和概览卡同一种有厚度的板：不描边，边界靠顶边高光、底边暗线和投影。 */
.trend-card {
  display: grid;
  /* 在 .trend-grid 里：四块各占父网格的一行（subgrid），同一行的卡互相对齐；
     单独放在别处时退回普通的四行网格。 */
  grid-row: span 4;
  grid-template-rows: subgrid;
  row-gap: var(--space-2);
  align-content: start;
  min-width: 0;
  padding: 18px 18px 16px;
  border-radius: var(--radius-lg);
  background: radial-gradient(90% 110% at 100% 0, color-mix(in srgb, var(--tone, transparent) var(--tone-wash), transparent), transparent 62%), var(--mat-card);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone, transparent) var(--tone-edge), transparent), var(--mat-rim), var(--mat-shadow);
  overflow: clip;
}
.trend-head { display: grid; align-content: start; gap: 4px; min-width: 0; }
/* 标题一列、按钮一列。按钮不许换行到标题上或下一张卡里。 */
.trend-top { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 8px; min-width: 0; }
.trend-actions { display: inline-flex; align-items: center; gap: 2px; min-width: 0; margin-right: -6px; }
/* 三枚都留在外面（常用），只是平时不带底：一页十几张卡，每张三个圆底会盖过读数。 */
.trend-actions :deep(:is(.metric-info, .pick-days, .ask-ai):not(:hover, .lit, .open, [aria-expanded='true'])) { background: none; box-shadow: none; }
.trend-actions :deep(.metric-info),
.trend-actions :deep(.pick-days),
.trend-actions :deep(.ask-ai) { position: relative; width: 30px; height: 30px; padding: 0; justify-content: center; gap: 0; }
.trend-actions :deep(.pick-days span),
.trend-actions :deep(.ask-ai span) { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.trend-actions :deep(.pick-days:has(b)) { width: auto; padding: 0 6px 0 7px; gap: 4px; }
.trend-baseline { align-self: center; margin-left: 4px; }
.trend-title { min-width: 0; overflow: hidden; color: var(--ink); font-size: var(--fs-md); font-weight: 700; line-height: 1.3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; padding-top: 5px; overflow-wrap: break-word; hyphens: auto; }
.trend-latest { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; min-width: 0; }
/* 和概览磁贴（overview/PinTile.vue）同一种读数：同一个数在两处长得一样。 */
.trend-latest > strong { color: var(--ink); }
.trend-latest :deep(strong), .trend-latest strong { font-family: var(--font-num); font-size: 32px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.01em; line-height: 1.12; }
.trend-latest :deep(small), .trend-latest small { color: var(--muted); font-size: var(--fs-sm); }
.trend-latest :deep(small + strong) { margin-left: 8px; }
.trend-day { margin-left: 6px; color: var(--muted); font-size: var(--fs-sm); }
.trend-meta {
  display: flex;
  flex-wrap: wrap;
  align-content: start;
  gap: var(--space-1) var(--space-3);
  margin: 0;
  color: var(--subtle);
  font-size: var(--fs-xs);
}
.trend-band { color: var(--muted); }
.trend-widened { color: var(--muted); font-weight: 600; }
/* 图表行随这一行的剩余高度伸展（同一行别的卡高一点，它也跟着高，不在底下空一截）。 */
.trend-chart, .trend-slot { width: 100%; height: auto; min-height: 150px; align-self: stretch; }
.trend-slot > :deep(*) { width: 100%; height: 100%; }
.trend-empty {
  display: flex;
  align-items: center;
  min-height: 150px;
  margin: 0;
  color: var(--subtle);
  font-size: var(--fs-sm);
}
.trend-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  align-self: start;
  gap: var(--space-1) var(--space-3);
  margin: 0;
  padding-top: var(--space-2);
  border-top: 1px solid var(--line);
}
.trend-stats > div { display: flex; align-items: baseline; gap: var(--space-1); }
.trend-stats dt { color: var(--subtle); font-size: var(--fs-xs); }
.trend-stats dd {
  margin: 0;
  color: var(--ink);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}
.trend-stats > div { white-space: nowrap; }
.trend-stats-unit { margin-left: 3px; color: var(--subtle); font-size: var(--fs-2xs); white-space: nowrap; }
</style>

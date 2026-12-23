import { displayDateTimeFormatter } from './dateTime';
import { isFiniteNumber } from './format';
import { downsample } from './workoutRoute';
import type { AxisRange } from './chartAxis';
import type { ChartPalette } from './echartsTheme';
import type { WorkoutLapKind, WorkoutSeriesSample } from '../types';

/* 运动详情里的逐点折线图（心率 / 配速 / 海拔 / 步频）的数据与 ECharts 配置。纯函数。 */

export type SeriesKey = keyof Pick<WorkoutSeriesSample, 'heart_rate' | 'pace' | 'altitude_m' | 'cadence'>;
export type ChartPoint = { t: number; v: number };

/** 取出一列采样，去掉明显不合理的值（心率 20–250、配速 1–60 分/公里、步频 0–300、海拔 -500–10000 米）。 */
export const sampleSeries = (samples: WorkoutSeriesSample[] | undefined, key: SeriesKey): ChartPoint[] =>
  (samples ?? [])
    .map((sample) => ({ t: new Date(sample.timestamp).getTime(), v: sample[key] }))
    .filter((point): point is ChartPoint => {
      if (!Number.isFinite(point.t) || !isFiniteNumber(point.v)) return false;
      if (key === 'heart_rate') return point.v >= 20 && point.v <= 250;
      if (key === 'pace') return point.v >= 1 && point.v < 60;
      if (key === 'cadence') return point.v > 0 && point.v < 300;
      return point.v >= -500 && point.v <= 10_000;
    });

export const chartStats = (points: readonly ChartPoint[]) => {
  if (points.length < 2) return null;
  let low = points[0]!;
  let high = low;
  let sum = 0;
  for (const point of points) {
    if (point.v < low.v) low = point;
    if (point.v > high.v) high = point;
    sum += point.v;
  }
  return { low, high, average: sum / points.length };
};

/**
 * 秒 → `m'ss"`。配速图的纵轴、提示、标注和卡头统计都用这一种写法（2026-11-14 用户截图：
 * 轴上是 8:20、卡头是 2'18"，两套写法对不上）。画的已经是「每公里 / 每英里秒数」，这里不再换算单位。
 */
export const paceSeconds = (seconds: number): string => {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, '0')}"`;
};

export interface LineOptionOpts {
  color: string;
  unit: string;
  palette: ChartPalette;
  /** 纵轴范围（chartAxis.ts 算好的）；不给就交给 ECharts 按数据缩放。 */
  axis?: AxisRange | null;
  /** 纵轴倒过来：配速越快数越小，倒过来「好」才朝上，和别的图一致。 */
  inverse?: boolean;
  /** 纵轴刻度和提示里的数怎么写；不给就是保留一位小数的数字。 */
  format?: (value: number) => string;
  /** 均值线画在哪（配速用 距离 ÷ 运动时间，和卡头、概要卡同一个数）；不给就是这些点的算术平均。 */
  average?: number | null;
  highlights?: readonly ChartPoint[];
  /** 间歇段区间：供悬停气泡显示当前所在段名和配速。 */
  intervals?: readonly ChartIntervalBand[];
  /** 公里/圈区间：无间歇课时供悬停气泡显示「第 X 公里 · 配速」。 */
  splits?: readonly ChartSplitBand[];
  /** 疑似步频锁区间：悬停落入时在气泡末尾附加极简提示。 */
  cadenceLocks?: readonly ChartCadenceLockBand[];
  cadenceLockLabel?: string;
  /** 暂停区间：悬停落入时在气泡末尾明确写出「暂停 0:52」，不再让人以为是黑线 Bug。 */
  pauses?: readonly { start: number; end: number; label: string }[];
  /** 统一的整场时间轴边界：让心率/配速/海拔/步频四张图严格对齐实现跨图同步光标。 */
  timeBounds?: { min: number; max: number } | null;
}

/**
 * 平滑折线：点与点之间走直线（不画样条，样条会在尖峰两侧冲出数据里没有的鼓包），
 * 只把逐点的毛刺用前后各一两个点的均值抹平。极值点和指定的高亮点保持原值，卡头统计和标注才对得上。
 */
const easeNoise = (points: ChartPoint[], keep: Set<number>): ChartPoint[] => {
  if (points.length < 5) return points;
  const radius = points.length > 240 ? 2 : 1;
  return points.map((point, index) => {
    if (keep.has(point.t)) return point;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, index - radius); j <= Math.min(points.length - 1, index + radius); j += 1) {
      sum += points[j]!.v;
      count += 1;
    }
    return { t: point.t, v: sum / count };
  });
};

/** 标注小牌：图上的数字都带一块底，压在网格线和面积上也读得清。 */
const tag = (palette: ChartPalette) => ({
  backgroundColor: palette.tooltipBg,
  borderColor: palette.tooltipBorder,
  borderWidth: 1,
  borderRadius: 6,
  padding: [2, 6],
});

/** 一张带均值虚线的面积折线图；少于两个点时返回 null（不画图，不编数据）。 */
export const lineOption = (points: ChartPoint[], opts: LineOptionOpts) => {
  const { color, unit, palette, axis, inverse = false, format } = opts;
  if (points.length < 2) return null;
  const stats = chartStats(points)!;
  const avg = isFiniteNumber(opts.average) ? opts.average : stats.average;
  let plotted = downsample(points);
  if (plotted !== points) {
    const keep = new Set([stats.low.t, stats.high.t, ...(opts.highlights ?? []).map((point) => point.t)]);
    const byTime = new Map(plotted.map((point) => [point.t, point]));
    for (const point of points) {
      if (keep.has(point.t)) byTime.set(point.t, point);
    }
    plotted = [...byTime.values()].sort((a, b) => a.t - b.t);
  }
  plotted = easeNoise(plotted, new Set([stats.low.t, stats.high.t, ...(opts.highlights ?? []).map((point) => point.t)]));
  // 时间轴的刻度间隔钉在「整分钟、大约四格」：短短几分钟的记录里 ECharts 会按秒
  // 切刻度，「19:44 19:46 19:48」挤成一串，hideOverlap 管不到时间轴的两级标签。
  const span = points[points.length - 1]!.t - points[0]!.t;
  const tick = Math.max(60_000, Math.ceil(span / 4 / 60_000) * 60_000);
  return {
    animation: false,
    grid: { left: 8, right: 18, top: 12, bottom: 8, containLabel: true },
    xAxis: {
      type: 'time',
      ...(opts.timeBounds ? { min: opts.timeBounds.min, max: opts.timeBounds.max } : {}),
      splitNumber: 4,
      minInterval: tick,
      maxInterval: tick,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.axis, fontSize: 14.5, hideOverlap: true, formatter: '{HH}:{mm}' },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      // 自己定轴时：上下各留一截，峰值和它的标注牌不顶着图边；刻度四格左右，字不挤成一串。
      ...(axis ? { min: axis.min, max: axis.max, interval: axis.interval } : { boundaryGap: ['10%', '16%'], splitNumber: 4 }),
      inverse,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.axis, fontSize: 14.5, ...(format ? { formatter: format } : {}) },
      splitLine: { show: true, lineStyle: { color: palette.gridSoft, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: palette.tooltipText, fontSize: 14 },
      extraCssText: 'border-radius:12px;box-shadow:0 10px 28px rgb(var(--drop) / calc(.18 * var(--drop-k)));-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);',
      axisPointer: { type: 'line', lineStyle: { color: palette.axis, width: 1, type: 'solid', opacity: 0.55 } },
      formatter: (params: Array<{ value: [number, number]; color?: string }>) => {
        const point = Array.isArray(params) ? params[0] : params;
        if (!point) return '';
        const atMs = point.value[0];
        const time = displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(atMs));
        const value = format ? format(point.value[1]) : String(Math.round(point.value[1]));
        const dot = typeof point.color === 'string' ? point.color : color;
        const hitInterval = opts.intervals?.find((seg) => atMs >= seg.start && atMs <= seg.end);
        const hitSplit = !hitInterval ? opts.splits?.find((seg) => atMs >= seg.start && atMs <= seg.end) : undefined;
        const hitPause = opts.pauses?.find((seg) => atMs >= seg.start && atMs <= seg.end);
        const hitLock = opts.cadenceLocks?.find((seg) => atMs >= seg.start && atMs <= seg.end);
        const segText = hitInterval
          ? `${hitInterval.label}${hitInterval.pace ? ` · ${hitInterval.pace}` : ''}`
          : hitSplit
            ? `${hitSplit.label}${hitSplit.pace ? ` · ${hitSplit.pace}` : ''}`
            : '';
        const pauseNote = hitPause
          ? `<span style="margin-left:6px;padding-left:6px;border-left:1px solid ${palette.tooltipBorder};opacity:.85;font-size:12px">${hitPause.label}</span>`
          : '';
        const lockNote = hitLock && opts.cadenceLockLabel
          ? `<span style="margin-left:6px;padding-left:6px;border-left:1px solid ${palette.tooltipBorder};opacity:.8;font-size:12px">${opts.cadenceLockLabel}</span>`
          : '';
        const segNote = segText
          ? `<span style="margin-left:6px;padding-left:6px;border-left:1px solid ${palette.tooltipBorder};opacity:.8;font-size:12.5px">${segText}</span>`
          : '';
        return `<div style="display:flex;align-items:baseline;gap:8px;white-space:nowrap">`
          + `<span style="align-self:center;width:8px;height:8px;border-radius:50%;background:${dot}"></span>`
          + `<b style="font-size:17px;font-weight:650;font-variant-numeric:tabular-nums">${value}</b>`
          + `<span style="opacity:.7">${unit}</span>`
          + `<span style="margin-left:6px;opacity:.6;font-variant-numeric:tabular-nums">${time}</span>${segNote}${pauseNote}${lockNote}</div>`;
      },
    },
    series: [{
      type: 'line',
      data: plotted.map((point) => [point.t, point.v]),
      smooth: false,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 9,
      itemStyle: { color, borderColor: palette.surface, borderWidth: 2 },
      emphasis: { scale: false },
      clip: true,
      lineStyle: { width: 2, color, join: 'round', cap: 'round' },
      areaStyle: {
        // 面积从线往「差」的那一头填：倒过来的配速轴里差（慢）在下面，所以填到轴最大值那一端
        // （曾经填到最小值，也就是顶上——用户截图里配速像倒挂着）。
        origin: inverse ? 'end' : 'start',
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: `${color}40` },
            { offset: 1, color: `${color}00` },
          ],
        },
      },
      markLine: {
        silent: true,
        symbol: 'none',
        lineStyle: { type: 'dashed', color: palette.mark, width: 1.2 },
        data: [{ yAxis: format ? avg : Math.round(avg) }],
        label: { show: false },
      },
    }],
  };
};

/* ── 卡变大就多画细节（2026-11-13 用户：卡拉大了内容也该多，不是同一张图放大）。 ──
   整场一直都画（不截取一段）。档位按卡的宽 × 高（2026-11-14：只按宽分档，拉高了什么都不加）：
   心率图每一档都按手表划的区间给折线分段着色（跨两个区间以上才分）；
   中档：时间刻度更密、平均线标上数、暂停段铺灰，加区间色带（区间名在右侧槽里）；
   大档：再标出最高 / 最低点。
   只画已有的数：没有区间就不画色带，不编数据。 */
export type ChartTier = 'sm' | 'md' | 'lg';
export const chartTier = (width: number, height = Infinity): ChartTier => {
  if (width >= 760 && height >= 360) return 'lg';
  if (width >= 440 && height >= 250) return 'md';
  return 'sm';
};
/**
 * 一张图表卡里的字号，按档位一套（2026-11-15 用户截图「字体大小不匹配」）：
 * - 轴上的字不大于卡里的小标签（以前轴 14.5、标签 13，轴反而更显眼）；
 * - 卡放大了头部的数字和标签跟着大（以前固定 22，卡铺满整个舞台数字还是那么小）；
 * - 心率 / 配速 / 海拔 / 步频几张卡同一档同一套，不各写各的。
 * 卡的 CSS（WorkoutChartCard 的 --chart-*）和图里的字（withFontSize）都从这里取。
 */
export const CHART_TYPE: Record<ChartTier, { num: number; numLong: number; label: number; axis: number }> = {
  sm: { num: 18.5, numLong: 17.5, label: 13, axis: 12 },
  md: { num: 22, numLong: 20, label: 13, axis: 13 },
  lg: { num: 28, numLong: 24, label: 14.5, axis: 14.5 },
};

/** 把轴、均值线、极值点上的字换成这一档的字号。 */
export const withFontSize = <T extends LineOption>(option: T, tier: ChartTier): T => {
  const px = CHART_TYPE[tier].axis;
  const label = (axis: { axisLabel: Record<string, unknown> }) => ({ ...axis, axisLabel: { ...axis.axisLabel, fontSize: px } });
  const series = option.series.map((line) => {
    const rich = line as typeof line & { markPoint?: { label?: Record<string, unknown> }; markArea?: { label?: Record<string, unknown> } };
    return {
      ...line,
      markLine: { ...line.markLine, label: { ...line.markLine.label, fontSize: px } },
      ...(rich.markPoint ? { markPoint: { ...rich.markPoint, label: { ...rich.markPoint.label, fontSize: px } } } : {}),
      ...(rich.markArea ? { markArea: { ...rich.markArea, label: { ...rich.markArea.label, fontSize: px - 1 } } } : {}),
    };
  });
  return { ...option, xAxis: label(option.xAxis), yAxis: label(option.yAxis), series } as T;
};

export interface ChartBand { index: number; low: number | null; high: number }
export interface ChartIntervalBand {
  lapIndex: number;
  start: number;
  end: number;
  kind: WorkoutLapKind;
  label: string;
  pace?: string;
  /** 若该段是被识别出的第 N 组快段（0 起）。 */
  repIndex?: number;
  /** 若该段是紧跟第 N 组快段后的恢复段（0 起）。 */
  recoveryOf?: number;
}
export interface ChartSplitBand {
  label: string;
  start: number;
  end: number;
  pace?: string;
}
export interface ChartCadenceLockBand {
  start: number;
  end: number;
  avgHr: number;
  avgCadence: number;
}
export interface ChartDriftOnset {
  timeMs: number;
  km: number;
  /** 水平正写的简短标签（如 `11 km 漂移`）。 */
  label?: string;
}
export interface ChartFocusWindow {
  start: number;
  end: number;
  secondary?: { start: number; end: number } | null;
  repIndex?: number;
}
export interface ChartDetail {
  color: string;
  palette: ChartPalette;
  format?: (value: number) => string;
  /** 心率区间（手表随运动下发的上界），从低到高。 */
  bands?: ChartBand[];
  /** 区间色（按 band.index 取，和心率区间卡同一套）。 */
  zoneColor?: (index: number) => string;
  /** 暂停段（毫秒时间戳）。 */
  pauses?: Array<{ start: number; end: number }>;
  /** 间歇阶段垂直微光带（与 Z1–Z5 横向带协同，不脏画面）。 */
  intervalBands?: ChartIntervalBand[];
  /** 漂移拐点（淡竖虚线 + 极小公里标，平时极克制）。 */
  driftOnset?: ChartDriftOnset | null;
  /** 疑似步频锁区间（极轻灰底带，悬停气泡提示原因）。 */
  cadenceLocks?: ChartCadenceLockBand[];
  /** 大档标出来的两个极值点；不给就是数据的最高 / 最低。配速给剔除停顿后的最快 / 最慢，和卡头一致。 */
  extremes?: ChartPoint[];
}
type LineOption = NonNullable<ReturnType<typeof lineOption>>;
type AreaEdge = { xAxis?: number; yAxis?: number; name?: string; itemStyle?: Record<string, unknown>; label?: Record<string, unknown> };

/** 心率区间：只留和纵轴有交集的几段，夹到轴范围里（轴外的区间名不浮在图外）。 */
const visibleBands = (bands: ChartBand[], values: number[]) => {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return bands
    .map((band) => ({ ...band, low: band.low ?? -Infinity }))
    .filter((band) => band.high > lo && band.low < hi)
    .map((band) => ({ index: band.index, from: Math.max(band.low, lo), to: Math.min(band.high, hi), low: band.low, high: band.high }));
};

/** 折线按区间分段着色（visualMap）：每一档都有。显式的 lineStyle.color 会盖过 visualMap，所以着色时线不带颜色。 */
const zoneLine = (detail: ChartDetail, bands: ReturnType<typeof visibleBands>) => {
  const zoneColor = detail.zoneColor ?? (() => detail.color);
  return {
    show: false,
    type: 'piecewise',
    seriesIndex: 0,
    dimension: 1,
    pieces: bands.map((band) => ({ ...(Number.isFinite(band.low) ? { gt: band.low } : {}), lte: band.high, color: zoneColor(band.index) })),
    outOfRange: { color: detail.color },
  };
};

export const withDetail = (
  option: LineOption,
  tier: ChartTier,
  detail: ChartDetail,
  focus: number | ChartFocusWindow | null = null,
): LineOption => {
  const [series] = option.series;
  const data = series.data;
  const activeRepIndex = typeof focus === 'number' ? focus : focus?.repIndex ?? null;
  const focusWindow = typeof focus === 'object' && focus !== null ? focus : null;
  /* 至少跨两个区间才分色。整场都在一个区间里（2026-11-17 用户散步全程 Z0）时，visualMap 只有一段、没有有限的分界，
     ECharts 的 getVisualGradient 拿到空的色标会抛错（读 undefined.coord）：这张图的线画不出来，实例卡在「渲染中」，
     之后的 resize / 隐藏提示框全被吞掉；色带也铺满整张图、什么都没区分。一个区间就照常画线，占比条照样写着 Z0 100%。 */
  const crossed = detail.bands?.length ? visibleBands(detail.bands, data.map((d) => d[1])) : [];
  const bands = crossed.length >= 2 ? crossed : [];
  const intervalAreas = (): Array<[AreaEdge, AreaEdge]> => {
    const segs = detail.intervalBands;
    const { palette } = detail;
    const out: Array<[AreaEdge, AreaEdge]> = [];
    if (segs?.length) {
      for (const seg of segs) {
        const isFocusedRep = activeRepIndex != null && seg.repIndex === activeRepIndex;
        const isFocusedRec = activeRepIndex != null && seg.recoveryOf === activeRepIndex;
        if (seg.kind === 'work') {
          const alpha = isFocusedRep ? '24' : activeRepIndex != null ? '08' : '10';
          out.push([
            {
              xAxis: seg.start,
              name: seg.repIndex != null ? String(seg.repIndex + 1) : '',
              itemStyle: { color: `${palette.series.heart}${alpha}` },
              label: {
                show: isFocusedRep && seg.repIndex != null && tier !== 'sm',
                position: 'insideTop',
                distance: 4,
                color: palette.series.heart,
                fontSize: 10.5,
                fontWeight: 650,
              },
            },
            { xAxis: seg.end },
          ]);
        } else if (isFocusedRec) {
          out.push([
            {
              xAxis: seg.start,
              itemStyle: { color: `${palette.series.pace}1c` },
              label: { show: false },
            },
            { xAxis: seg.end },
          ]);
        }
      }
    }
    // 睡眠页同款干净无边框柔光选区带（彻底告别红色虚线矩形框）。
    if (focusWindow && (activeRepIndex == null || !segs?.length)) {
      out.push([
        {
          xAxis: focusWindow.start,
          itemStyle: { color: `${palette.series.pace}22` },
          label: { show: false },
        },
        { xAxis: focusWindow.end },
      ]);
      if (focusWindow.secondary) {
        out.push([
          {
            xAxis: focusWindow.secondary.start,
            itemStyle: { color: `${palette.axis}16` },
            label: { show: false },
          },
          { xAxis: focusWindow.secondary.end },
        ]);
      }
    }
    for (const lock of detail.cadenceLocks ?? []) {
      out.push([
        {
          xAxis: lock.start,
          itemStyle: { color: `${palette.axis}1e` },
          label: { show: false },
        },
        { xAxis: lock.end },
      ]);
    }
    return out;
  };
  if (tier === 'sm') {
    const smAreas = intervalAreas();
    if (!bands.length && !smAreas.length) return option;
    const smSeries = {
      ...series,
      ...(bands.length ? { lineStyle: { width: series.lineStyle.width } } : {}),
      ...(smAreas.length ? { markArea: { silent: true, data: smAreas } } : {}),
    };
    return {
      ...option,
      series: [smSeries],
      ...(bands.length ? { visualMap: zoneLine(detail, bands) } : {}),
    } as unknown as LineOption;
  }
  const span = data[data.length - 1]![0] - data[0]![0];
  const parts = tier === 'lg' ? 8 : 6;
  const tick = Math.max(60_000, Math.ceil(span / parts / 60_000) * 60_000);
  const fmt = (value: number) => (detail.format ? detail.format(value) : String(Math.round(value)));
  const { palette, color } = detail;
  const label = { color: palette.tooltipText, fontSize: 12.5, fontWeight: 600, ...tag(palette) };
  const areas: Array<[AreaEdge, AreaEdge]> = [];
  for (const pause of detail.pauses ?? []) {
    areas.push([{
      xAxis: pause.start,
      itemStyle: { color: `${palette.axis}16` },
      label: { show: true, position: 'insideTop', distance: 4, color: palette.axis, fontSize: 10, formatter: () => '⏸' },
    }, { xAxis: pause.end }]);
  }
  areas.push(...intervalAreas());
  const zoneColor = detail.zoneColor ?? (() => color);
  for (const band of bands) {
    const tone = zoneColor(band.index);
    areas.push([
      { yAxis: band.from, name: `Z${band.index}`, itemStyle: { color: `${tone}1c` }, label: { color: tone } },
      { yAxis: band.to },
    ]);
  }
  const markLineData: Array<Record<string, unknown>> = [...series.markLine.data];
  if (detail.driftOnset) {
    const first = data[0]![0];
    const at = span > 0 ? (detail.driftOnset.timeMs - first) / span : 0.5;
    const align = at < 0.14 ? 'left' : at > 0.86 ? 'right' : 'center';
    markLineData.push({
      xAxis: detail.driftOnset.timeMs,
      lineStyle: { type: 'dashed', color: `${palette.series.heart}99`, width: 1.2 },
      label: {
        show: true,
        rotate: 0,
        position: 'end',
        align,
        distance: 5,
        color: palette.series.heart,
        fontSize: 11,
        fontWeight: 650,
        backgroundColor: palette.tooltipBg,
        borderColor: `${palette.series.heart}55`,
        borderWidth: 1,
        borderRadius: 6,
        padding: [2, 7],
        formatter: () => detail.driftOnset!.label ?? `${detail.driftOnset!.km} km`,
      },
    });
  }
  const line: Record<string, unknown> = {
    ...series,
    // 按区间分段着色时线不能自带颜色：显式的 lineStyle.color 会盖过 visualMap。
    lineStyle: bands.length ? { width: series.lineStyle.width } : series.lineStyle,
    markLine: {
      ...series.markLine,
      // 均值的数挂在线的右端、绘图区里面：左端紧挨纵轴刻度，压在一起读不清；区间名在绘图区外的槽里，不会撞上。
      label: { show: true, position: 'insideEndTop', distance: 4, ...label, color: palette.axis, formatter: (p: { value: number }) => fmt(p.value) },
      data: markLineData,
    },
    ...(areas.length ? {
      markArea: {
        silent: true,
        label: { show: true, position: 'right', distance: 6, fontSize: 11, fontWeight: 600 },
        data: areas,
      },
    } : {}),
  };
  const topPad = tier === 'lg' ? 38 : detail.driftOnset ? 32 : option.grid.top;
  const next = {
    ...option,
    // 区间名放在绘图区右侧的槽里，不压在折线上；有漂移拐点或大档极值时顶部留足安全区，绝不裁切半截。
    grid: { ...option.grid, top: topPad, right: bands.length ? 44 : option.grid.right },
    xAxis: { ...option.xAxis, splitNumber: parts, minInterval: tick, maxInterval: tick },
    series: [line],
  } as unknown as LineOption & Record<string, unknown>;
  if (bands.length) {
    // 折线按区间分段着色（成熟的运动软件都这么画）：一眼看出哪段在哪个区间。
    next.visualMap = zoneLine(detail, bands);
  }
  if (tier === 'lg') {
    /* 极值的数字带底牌挂在点上方；离左右边太近时朝里对齐，不压纵轴刻度、不伸出卡外。 */
    const first = data[0]![0];
    const edge = (t: number) => {
      const at = span > 0 ? (t - first) / span : 0.5;
      return at < 0.12 ? 'left' : at > 0.88 ? 'right' : 'center';
    };
    const raw = detail.extremes?.length ? detail.extremes : (() => {
      let lo = data[0]!;
      let hi = lo;
      for (const d of data) { if (d[1] < lo[1]) lo = d; if (d[1] > hi[1]) hi = d; }
      return [{ t: hi[0], v: hi[1] }, { t: lo[0], v: lo[1] }];
    })();
    line.markPoint = {
      symbol: 'circle',
      symbolSize: 8,
      itemStyle: { color, borderColor: palette.surface, borderWidth: 2 },
      label: { show: true, position: 'top', distance: 8, ...label, formatter: (p: { value: number }) => fmt(p.value) },
      data: raw.map((p) => ({ coord: [p.t, p.v], value: p.v, label: { align: edge(p.t) } })),
    };
  }
  return next;
};

/**
 * 纵轴刻度跟着图的高走（2026-11-14：舞台上一列叠三张图时，配速轴 3'10"…4'00" 六个刻度挤成一团）：
 * 每个刻度至少 PX_PER_TICK 像素，给定的间隔太密就按整倍数放宽（轴的上下界不动，刻度仍落在整数上）。
 * 没给轴范围（ECharts 自己切）时只限 splitNumber。
 */
const PX_PER_TICK = 34;
export const fitTicks = <T extends LineOption>(option: T, plotHeight: number): T => {
  const most = Math.max(2, Math.floor(plotHeight / PX_PER_TICK));
  const y = option.yAxis as LineOption['yAxis'] & { min?: number; max?: number; interval?: number; splitNumber?: number };
  if (y.min == null || y.max == null || !y.interval) return { ...option, yAxis: { ...y, splitNumber: Math.min(5, most) } };
  // 按格数算（整数），不在浮点上取余：n 格里挑最小的约数 d，让 n / d 不超过 most，刻度仍落在原来的整刻度上。
  const n = Math.round((y.max - y.min) / y.interval);
  if (n <= most) return option;
  let d = 2;
  while (d < n && (n % d !== 0 || n / d > most)) d += 1;
  return { ...option, yAxis: { ...y, interval: y.interval * d } };
};

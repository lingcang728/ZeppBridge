/** 力量进步两张图的 ECharts 选项。 */
import type { ChartPalette } from '../echartsTheme';
import { kgIn } from '../strengthFormat';
import type { StrengthWeek } from '../../types';
import type { CurvePoint, WeekKind } from './progress';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const lines = (rows: string[]) => rows.map(escapeHtml).join('<br>');
const axisLabel = (palette: ChartPalette) => ({ fontSize: 12.5, color: palette.axis, hideOverlap: true, margin: 10 });
const splitLine = (palette: ChartPalette) => ({ lineStyle: { color: palette.gridSoft, type: 'dashed' } });
/** 悬停提示：一块圆角玻璃，和运动详情的图同一个样子。 */
const tooltipLook = (palette: ChartPalette) => ({
  backgroundColor: palette.tooltipBg,
  borderColor: palette.tooltipBorder,
  borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: palette.tooltipText, fontSize: 13 },
  extraCssText: 'border-radius:12px;box-shadow:0 10px 28px rgb(var(--drop) / calc(.18 * var(--drop-k)));-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);line-height:1.55;',
});

export interface CurveText {
  color: string;
  palette: ChartPalette;
  day: (date: string) => string;
  /** 悬停里的几行：这一场的读数。 */
  lines: (point: CurvePoint) => string[];
  number: (value: number) => string;
  /** 次数这类整数轴。 */
  whole: boolean;
}

/** 单动作曲线：一场一个点，刷新纪录的点画大一圈。只有一个点也画出来。 */
export const curveOption = (points: readonly CurvePoint[], text: CurveText): Record<string, unknown> => ({
  animation: false,
  grid: { left: 6, right: 16, top: 18, bottom: 6, containLabel: true },
  tooltip: {
    trigger: 'axis',
    confine: true,
    ...tooltipLook(text.palette),
    axisPointer: { type: 'line', lineStyle: { color: text.palette.axis, width: 1, opacity: 0.5 } },
    formatter: (params: Array<{ dataIndex: number }>) => {
      const point = points[params[0]?.dataIndex ?? -1];
      return point ? lines([text.day(point.date), ...text.lines(point)]) : '';
    },
  },
  xAxis: {
    type: 'category', data: points.map((point) => text.day(point.date)), boundaryGap: points.length < 3,
    axisTick: { show: false }, axisLine: { show: false }, axisLabel: axisLabel(text.palette),
  },
  yAxis: {
    type: 'value', scale: true, splitNumber: 3, ...(text.whole ? { minInterval: 1 } : {}),
    axisLabel: { ...axisLabel(text.palette), formatter: text.number }, splitLine: splitLine(text.palette),
  },
  series: [{
    type: 'line',
    data: points.map((point) => ({
      value: Math.round(point.value * 100) / 100,
      symbolSize: point.record ? 13 : 6,
      itemStyle: point.record ? { color: text.color, borderColor: text.palette.surface, borderWidth: 2.5 } : { color: text.color },
    })),
    symbol: 'circle',
    showSymbol: true,
    // 平滑折线：点与点之间走直线，样条会在两场之间画出没练过的鼓包。
    smooth: false,
    lineStyle: { width: 2.5, color: text.color, join: 'round', cap: 'round' },
    itemStyle: { color: text.color },
    areaStyle: {
      color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${text.color}33` }, { offset: 1, color: `${text.color}00` }] },
    },
  }],
});

export interface WeekText {
  palette: ChartPalette;
  day: (date: string) => string;
  muscle: (group: string) => string;
  color: (group: string) => string;
  loadColor: string;
  unit: 'kg' | 'lb';
  value: (kind: WeekKind, value: number) => string;
  /** 这一周有几场没有逐组记录、是不是只盖住了一部分。 */
  notes: (week: StrengthWeek) => string[];
}

const muscleValue = (week: StrengthWeek, group: string, kind: WeekKind, unit: 'kg' | 'lb'): number | null => {
  const row = week.muscles.find((muscle) => muscle.muscleGroup === group);
  if (!row) return null;
  if (kind === 'sets') return row.sets || null;
  return row.volumeKg === null ? null : Math.round(kgIn(row.volumeKg, unit));
};

/** 每周一根柱：组数 / 容量按肌群叠，生理负荷是单独一种颜色的柱。 */
export const weekOption = (weeks: readonly StrengthWeek[], groups: readonly string[], kind: WeekKind, text: WeekText): Record<string, unknown> => {
  // 细柱、圆角，叠起来的各段之间留一道底色缝：一段一段分得清，不是一整块色砖。
  const bar = { type: 'bar', barMaxWidth: 18, barCategoryGap: '42%' };
  const series = kind === 'load'
    ? [{ ...bar, name: '', itemStyle: { color: text.loadColor, borderRadius: [5, 5, 2, 2] }, data: weeks.map((week) => week.trainingLoad) }]
    : groups.map((group) => ({ ...bar, name: group, stack: 'muscle', itemStyle: { color: text.color(group), borderColor: text.palette.surface, borderWidth: 1.5, borderRadius: 4 }, data: weeks.map((week) => muscleValue(week, group, kind, text.unit)) }));
  return {
    animation: false,
    grid: { left: 6, right: 8, top: 14, bottom: 6, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      ...tooltipLook(text.palette),
      axisPointer: { type: 'shadow', shadowStyle: { color: `${text.palette.axis}1a` } },
      formatter: (params: Array<{ dataIndex: number; seriesName: string; value: unknown }>) => {
        const week = weeks[params[0]?.dataIndex ?? -1];
        if (!week) return '';
        const rows = params.flatMap(({ seriesName, value }) => (typeof value === 'number'
          ? [kind === 'load' ? text.value(kind, value) : `${text.muscle(seriesName)}  ${text.value(kind, value)}`]
          : []));
        return lines([`${text.day(week.weekStart)} – ${text.day(week.weekEnd)}`, ...rows, ...text.notes(week)]);
      },
    },
    xAxis: {
      type: 'category', data: weeks.map((week) => text.day(week.weekStart)),
      axisTick: { show: false }, axisLine: { show: false }, axisLabel: axisLabel(text.palette),
    },
    yAxis: { type: 'value', splitNumber: 3, minInterval: 1, axisLabel: axisLabel(text.palette), splitLine: splitLine(text.palette) },
    series,
  };
};

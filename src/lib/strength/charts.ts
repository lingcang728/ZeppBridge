/** 力量进步两张图的 ECharts 选项。 */
import type { ChartPalette } from '../echartsTheme';
import { kgIn } from '../strengthFormat';
import type { StrengthWeek } from '../../types';
import type { CurvePoint, WeekKind } from './progress';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const lines = (rows: string[]) => rows.map(escapeHtml).join('<br>');
const axisLabel = (palette: ChartPalette) => ({ fontSize: 12, color: palette.axis, hideOverlap: true });
const splitLine = (palette: ChartPalette) => ({ lineStyle: { color: palette.gridSoft, type: 'dashed' } });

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
  grid: { left: 4, right: 14, top: 16, bottom: 4, containLabel: true },
  tooltip: {
    trigger: 'axis',
    confine: true,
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
    lineStyle: { width: 2, color: text.color },
    itemStyle: { color: text.color },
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
  const bar = { type: 'bar', barMaxWidth: 26 };
  const series = kind === 'load'
    ? [{ ...bar, name: '', itemStyle: { color: text.loadColor, borderRadius: [4, 4, 0, 0] }, data: weeks.map((week) => week.trainingLoad) }]
    : groups.map((group) => ({ ...bar, name: group, stack: 'muscle', itemStyle: { color: text.color(group), borderColor: text.palette.surface, borderWidth: 1 }, data: weeks.map((week) => muscleValue(week, group, kind, text.unit)) }));
  return {
    animation: false,
    grid: { left: 4, right: 8, top: 12, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      axisPointer: { type: 'shadow' },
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

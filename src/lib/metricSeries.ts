import { displayDateTimeFormatter, parseDisplayDate } from './dateTime';
import type { MetricSeries, MetricSeriesPoint } from '../types';
import { paceSecondsPerBigUnit } from './units';
import { defineMessages, messagesOf } from '../i18n';
import { DISPLAY_RANGE_DAYS, rangeOptions } from './rangeOptions';
import { resolvedTheme } from '../composables/useTheme';
import { chartPalettes } from './echartsTheme';
import { today as currentToday } from './currentDay';

const messages = defineMessages(
  {
    noRecordsToShow: '没有可显示的记录',
    noRecordsInWindow: (days: number) => `近 ${days} 天无记录`,
    coverage: (days: number, withData: number) => `${days} 天中 ${withData} 天有记录`,
    dayRange: (low: string, high: string, unit: string) => `当日区间 ${low} – ${high}${unit}`,
    samples: (count: number) => `${count} 次读数`,
  },
  {
    noRecordsToShow: 'No records to show',
    noRecordsInWindow: (days: number) => `No records in the last ${days} days`,
    coverage: (days: number, withData: number) => `${withData} of ${days} days have records`,
    dayRange: (low: string, high: string, unit: string) => `That day ranged ${low} – ${high}${unit}`,
    samples: (count: number) => `${count} readings`,
  },
  {
    noRecordsToShow: 'Sin registros para mostrar',
    noRecordsInWindow: (days: number) => `Sin registros en los últimos ${days} días`,
    coverage: (days: number, withData: number) => `${withData} de ${days} días con registros`,
    dayRange: (low: string, high: string, unit: string) => `Rango del día: ${low} – ${high}${unit}`,
    samples: (count: number) => `${count} lecturas`,
  },
  'lib/metricSeries',
);

const copy = () => messagesOf(messages);

/**
 * The three windows the body and training screens offer.
 *
 * Six months is not decoration: VO₂max and lactate threshold are measured a
 * handful of times a year, so a 30-day window shows an empty chart for metrics
 * the library actually holds a year of.
 */
export const SERIES_RANGE_DAYS = DISPLAY_RANGE_DAYS;

export type SeriesRangeDays = (typeof DISPLAY_RANGE_DAYS)[number];

/** 范围切换按钮的文字。跟着当前语言走，所以是函数而不是常量数组。 */
export const seriesRanges = (): Array<{ days: SeriesRangeDays; label: string }> =>
  rangeOptions(DISPLAY_RANGE_DAYS);

/** Index a `getMetricSeries` response by metric name. */
export const indexSeries = (series: MetricSeries[]): Record<string, MetricSeries> => {
  const map: Record<string, MetricSeries> = {};
  for (const item of series) map[item.metric] = item;
  return map;
};

/** 页面一次取多长：三档里最长的那档。短的两档从它尾部切出来（sliceSeries）。 */
export const SERIES_FETCH_DAYS = Math.max(...DISPLAY_RANGE_DAYS);

const shiftDate = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(y!, m! - 1, d! + days);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
};

/** 范围第一天：今天往回数 `days` 天（含今天），本地日。和后端 `end - (days - 1)` 同一个算法。 */
export const windowStartDate = (days: number, today = currentToday()): string => {
  const pad = (value: number) => String(value).padStart(2, '0');
  const end = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  return shiftDate(end, -(Math.max(1, Math.round(days)) - 1));
};

/** 和后端 storage/util.rs 的 round1 一致（值都是非负的健康读数，四舍五入方向不影响）。 */
const round1 = (value: number) => Math.round(value * 10) / 10;

/** BP extrema retain the measured range behind each daily average. */
export const metricExtrema = (metric: string, points: MetricSeriesPoint[]) => {
  const measured = metric.startsWith('blood_pressure_');
  const lows = points.map(p => measured ? (p.min ?? p.value) : p.value).filter(Number.isFinite);
  const highs = points.map(p => measured ? (p.max ?? p.value) : p.value).filter(Number.isFinite);
  return { minimum: lows.length ? Math.min(...lows) : null, maximum: highs.length ? Math.max(...highs) : null };
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Filter out non-finite values and invalid calendar dates, deduplicate by date
 * (keeping the latest entry for the same day), and sort chronologically without mutating input.
 */
export const cleanSeriesPoints = (points: readonly MetricSeriesPoint[]): MetricSeriesPoint[] => {
  const byDate = new Map<string, MetricSeriesPoint>();
  for (const point of points) {
    if (!Number.isFinite(point.value)) continue;
    if (!ISO_DATE_RE.test(point.date) || Number.isNaN(parseDisplayDate(point.date).getTime())) continue;
    byDate.set(point.date, point);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
};

const normalizeWindowDays = (days: number): number =>
  Number.isFinite(days) ? Math.max(1, Math.round(days)) : 1;

/**
 * 从一份长窗口序列的尾部切出最近 `days` 天，重算这一段的最新 / 平均 / 最低 / 最高 / 覆盖。
 *
 * 后端每个点只取决于那一天本身（按天聚合），和请求的窗口长短无关，所以「取 180 天再切
 * 出 7 天」和「直接取 7 天」逐字段相同（`get_metric_series` 的算法见 storage/metrics.rs）。
 * 切范围因此不用再走一趟 IPC + SQLite：点下去同一帧图表就开始换。
 */
export const sliceSeries = (series: MetricSeries, days: number, today = currentToday()): MetricSeries => {
  const safeDays = normalizeWindowDays(days);
  const start = windowStartDate(safeDays, today);
  const end = windowStartDate(1, today);
  const points = cleanSeriesPoints(series.points).filter((point) => point.date >= start && point.date <= end);
  const values = points.map((point) => point.value);
  return {
    ...series,
    points,
    latest: points[points.length - 1] ?? null,
    average: values.length ? round1(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
    ...metricExtrema(series.metric, points),
    days_with_data: points.length,
    window_days: safeDays,
  };
};

/**
 * 这段范围画不出曲线（没有记录、或只有一天）而更长的某一档画得出：最短的那一档；不用换就是 null。
 *
 * VO₂max 一年只测几次，范围停在 7 天时那张卡只剩一句「这段范围没有记录」——
 * 不要给人看一段空范围，自动跳到有记录的那一档。
 */
export const widerRangeWithData = (series: MetricSeries | null | undefined, days: number, today = currentToday()): SeriesRangeDays | null => {
  if (!series?.points.length) return null;
  const end = windowStartDate(1, today);
  const count = (span: number) => {
    const start = windowStartDate(span, today);
    return series.points.filter((point) => point.date >= start && point.date <= end).length;
  };
  // 本来就画得出曲线（两天以上）就不换。只有一天的也往长里找一档画得出曲线的——一个孤零零的读数
  // 加一句「画不出趋势」，和空着差不多；哪档都只有一天，就停在这里。
  const here = count(days);
  if (here >= 2) return null;
  const longer = SERIES_RANGE_DAYS.filter((span) => span > days);
  const trend = longer.find((span) => count(span) >= 2);
  if (trend) return trend;
  return here ? null : longer.find((span) => count(span) >= 1) ?? null;
};

/**
 * `sliceSeries` 作用到一整份按名字索引的序列上。
 *
 * 某项在这段范围里画不出曲线、更长的一档里画得出的，那一项按那一档切（`window_days` 跟着变长，
 * 卡片据此写明「这里显示的是 6 个月」，见 MetricTrendCard）；其余各项照常按 `days` 切。
 */
export const sliceIndexed = (
  series: Record<string, MetricSeries>,
  days: number,
  today = currentToday(),
): Record<string, MetricSeries> => {
  const out: Record<string, MetricSeries> = {};
  for (const [name, item] of Object.entries(series)) {
    out[name] = sliceSeries(item, widerRangeWithData(item, days, today) ?? days, today);
  }
  return out;
};

/** 按日期的数组（训练负荷平衡、日最高心率）同样从尾部切。 */
export const sliceByDate = <T extends { date: string }>(rows: T[], days: number, today = currentToday()): T[] => {
  const start = windowStartDate(days, today);
  return rows.filter((row) => row.date >= start);
};

export const latestValue = (series?: MetricSeries | null): number | null => {
  const value = series?.latest?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

/**
 * How much of the window is actually covered.
 *
 * Stated rather than smoothed over: a line drawn through 12 readings across
 * 180 days is not a 180-day trend, and the reader deserves to know that before
 * reading a slope into it.
 */
export const coverageLabel = (series?: MetricSeries | null): string => {
  const t = copy();
  // 调用方没给 series ≠ 尚未同步。那是同步状态，这里只谈能不能画出记录。
  if (!series) return t.noRecordsToShow;
  if (!series.days_with_data) return t.noRecordsInWindow(series.window_days);
  return t.coverage(series.window_days, series.days_with_data);
};

// 刻意不缓存成模块级常量：那样会把语言钉死在模块加载的那一刻，
// 切到英文之后坐标轴上的日期还是中文格式。
export const shortDate = (value: string): string => {
  // 纯日历日期按本地年月日解析：本地构造会把 2026-02-30 滚成 3 月 2 日，
  // parseDisplayDate 对不上就返回 Invalid Date，这里原样返回，不画假日子。
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return value;
  return displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(date);
};

/** Seconds per kilometre as `m:ss`, the unit runners actually read. */
/**
 * 每公里秒 → `m:ss`。跟随当前距离单位（英制下是每英里）。
 *
 * 单位后缀不在这里拼：调用点有的把它放进 `<i>` 里、有的放进 tooltip。
 * 它们统一用 `paceUnitLabel()`。
 */
export const formatPaceSeconds = (secondsPerKm?: number | null): string => {
  if (typeof secondsPerKm !== 'number' || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) {
    return '—';
  }
  const total = Math.round(paceSecondsPerBigUnit(secondsPerKm));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** 横轴日期最多写三四个，从最近一天往回等距数：小卡上一排日期比曲线还抢眼。 */
export const fewDates = (count: number) => {
  const step = Math.max(1, Math.ceil((count - 1) / 3));
  return (index: number) => (count - 1 - index) % step === 0;
};

export interface SeriesChartOptions {
  color: string;
  /** Decimal places for tooltips and axis labels. */
  decimals?: number;
  /** Render the day's measured spread as a band behind the line. */
  showSpread?: boolean;
  /** Format a value for the tooltip; defaults to a fixed-decimal number. */
  format?: (value: number) => string;
  unit?: string;
  /**
   * `bar`: values counted per day. Bars start at zero, because their length is the reading.
   * `dot`: a value measured once or a few times a day (blood pressure). A dot for the day's
   * average with a thin bar from its lowest to its highest reading; the axis need not start at zero.
   */
  chart?: 'line' | 'bar' | 'dot';
  /**
   * The lower half of a paired reading (blood pressure: diastolic under systolic). Each day becomes
   * one capsule from this value up to the main one; a day missing either half is left empty.
   */
  low?: MetricSeries | null;
  /** The lower dot's color; the main color when omitted. */
  lowColor?: string;
  /**
   * Put every calendar day between the first and last reading on the axis,
   * including the ones with no reading.
   *
   * Off by default the axis holds **only the days that carry a value**, so two
   * readings a week apart sit in neighbouring slots and the line runs straight
   * between them — the missing days are not drawn as gaps, they are not drawn
   * at all. For something measured most days that is a small distortion. For
   * something logged by hand it is not: it turns "I logged 51 of these 60 days"
   * into a picture of an unbroken habit.
   */
  calendarAxis?: boolean;
}

/** Every ISO day from `first` to `last`, inclusive. */
const calendarSpan = (first: string, last: string): string[] => {
  const start = new Date(`${first}T00:00:00Z`);
  const end = new Date(`${last}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const days: string[] = [];
  // 一年半的窗口最多 ~550 天，直接展开即可。
  for (let day = start; day <= end; day = new Date(day.getTime() + 86_400_000)) {
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
};

const hexToRgba = (hex: string, alpha: number): string => {
  const parsed = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!parsed) return hex;
  const int = Number.parseInt(parsed[1], 16);
  return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${alpha})`;
};

/**
 * A daily line (or bars), drawn only where days actually carry values.
 *
 * `connectNulls` stays off deliberately. A gap in the data is a gap on the
 * chart: joining across a fortnight of silence would draw a trend that was
 * never measured.
 *
 * That promise only holds with `calendarAxis`. Without it the axis is built
 * from the points themselves, so a missing day is not a null — it is simply
 * absent, and the line closes over it as if the days were adjacent. Anything
 * recorded by hand should pass `calendarAxis: true`.
 */
/**
 * 趋势图换数据（切范围、同步来了新数据）时的更新方式：整张换，新线从左往右重新画一遍。
 *
 * 以前是合并更新，让 ECharts 把旧线形「变」成新线形。可 7 天、1 个月、6 个月的点数
 * 不一样，ECharts 按下标对点：多出来的点从两头长出来、少掉的点缩回去，变的那半秒里
 * 线的左右两端各缺一截，看着像画坏了。重画一遍反而干净，而且每张图是排队一帧一张
 * 换的（useQueuedOption），整页像一道波扫过去。
 */
export const SMOOTH_CHART_UPDATE = { notMerge: true };

export const buildSeriesOption = (
  series: MetricSeries,
  options: SeriesChartOptions,
): Record<string, unknown> => {
  const decimals = options.decimals ?? 0;
  const format = options.format ?? ((value: number) => value.toFixed(decimals));
  const bar = options.chart === 'bar';
  const dot = options.chart === 'dot';
  const palette = chartPalettes[resolvedTheme.value];
  const lows = options.low ? new Map(options.low.points.map((point) => [point.date, point])) : null;
  /** 刻度上不写多余的零：12.00 → 12。 */
  const tick = (value: number) => (decimals > 0 ? format(value).replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '') : format(value));

  const byDate = new Map<string, MetricSeriesPoint>(
    series.points.map((point) => [point.date, point]),
  );

  // 有值的日子是数据；轴上多出来的日子是 null，`connectNulls: false` 让线断开、
  // 让柱子缺席。两种画法下「那天没有记录」都不会被画成一个值。
  const dates = options.calendarAxis && series.points.length
    ? calendarSpan(series.points[0].date, series.points[series.points.length - 1].date)
    : series.points.map((point) => point.date);
  const at = (date: string) => byDate.get(date) ?? null;
  const values = dates.map((date) => at(date)?.value ?? null);
  const hasSpread =
    Boolean(options.showSpread)
    && series.points.some((point) => typeof point.min === 'number' && typeof point.max === 'number');

  const spreadBase = dates.map((date) => {
    const point = at(date);
    return typeof point?.min === 'number' ? point.min : null;
  });
  const spreadHeight = dates.map((date) => {
    const point = at(date);
    return typeof point?.min === 'number' && typeof point.max === 'number'
      ? point.max - point.min
      : null;
  });

  /* 百分比的点图（血氧）贴着 100 封顶，自动刻度会写出 102：固定从 100 往下分两格。 */
  const floor = dot && options.unit === '%' ? Math.min(...series.points.map((point) => point.min ?? point.value)) : null;
  const half = floor === null || !Number.isFinite(floor) ? null : Math.max(1, Math.ceil((100 - floor) / 2));

  return {
    // 首次出现不扫入（省下整张画布逐帧重画）；切范围时整张重画（见 SMOOTH_CHART_UPDATE）。
    animationDuration: 0,
    animationEasing: 'cubicOut' as const,
    animationDurationUpdate: 360,
    animationEasingUpdate: 'cubicInOut' as const,
    // 左边按最长的刻度字留宽。右边留够半个日期标签的宽度：最后一个日期居中在最右那一点上，留 14px 时
    // 「28/09」会被画布裁成「28/0」。（不用 alignMaxLabel 贴边：贴边以后会和前一个标签叠在一起。）
    grid: { left: Math.min(64, Math.max(30, 12 + 8 * Math.max(0, ...values.map((value) => (value === null ? 0 : format(value).length))))), right: 24, top: 16, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ axisValue: string }>) => {
        const axisValue = Array.isArray(params) ? params[0]?.axisValue : undefined;
        const point = axisValue ? byDate.get(axisValue) : undefined;
        if (!point) return '';
        const unit = options.unit ? ` ${options.unit}` : '';
        const under = lows?.get(point.date);
        const spread =
          !lows && typeof point.min === 'number' && typeof point.max === 'number'
            ? `<br><span style="color:${palette.tooltipSub}">${copy().dayRange(format(point.min), format(point.max), unit)}</span>`
            : '';
        const samples = point.samples
          ? `<br><span style="color:${palette.tooltipDim}">${copy().samples(point.samples)}</span>`
          : '';
        return `<b>${format(point.value)}${under ? ` / ${format(under.value)}` : ''}</b>${unit} <span style="color:${palette.tooltipSub}">${shortDate(point.date)}</span>${spread}${samples}`;
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: bar || dot || !!lows,
      axisLabel: { formatter: shortDate, hideOverlap: true, fontSize: 13, interval: fewDates(dates.length) },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      // 柱子的长度就是读数，必须从 0 起；线和点看的是位置，可以只画有读数的那一段。
      scale: !bar,
      splitNumber: 2,
      ...(half ? { min: 100 - 2 * half, max: 100, interval: half } : {}),
      splitLine: { lineStyle: { type: 'solid', color: palette.gridSoft } },
      // 刻度不细过显示的小数位，免得取整后出现两个一样的「55」。
      minInterval: 10 ** -decimals,
      axisLabel: { fontSize: 13, formatter: tick },
    },
    series: lows ? [
      { type: 'bar', data: dates.map((date) => (at(date) ? lows.get(date)?.value ?? null : null)), stack: 'pair', barMaxWidth: 10, silent: true, itemStyle: { color: 'transparent' } },
      { type: 'bar', data: dates.map((date) => { const top = at(date), under = lows.get(date); return top && under ? top.value - under.value : null; }),
        stack: 'pair', barMaxWidth: 10, silent: true, itemStyle: { color: hexToRgba(options.color, dates.length > 60 ? 0.18 : 0.26), borderRadius: 5 } },
      ...([[values, options.color], [dates.map((date) => (at(date) ? lows.get(date)?.value ?? null : null)), options.lowColor ?? options.color]] as const).map(([data, color]) => ({
        type: 'line', data, showSymbol: true, showAllSymbol: true, symbol: 'circle', symbolSize: dates.length > 60 ? 4 : 8,
        itemStyle: { color }, lineStyle: { width: 0 },
      })),
    ] : [
      ...(hasSpread && dot
        ? [
            { type: 'bar', data: spreadBase, stack: 'spread', barMaxWidth: 10, silent: true, itemStyle: { color: 'transparent' } },
            { type: 'bar', data: spreadHeight, stack: 'spread', barMaxWidth: 10, silent: true, itemStyle: { color: hexToRgba(options.color, dates.length > 60 ? 0.14 : 0.24), borderRadius: 5 } },
          ]
        : hasSpread
        ? [
            {
              type: 'line',
              data: spreadBase,
              stack: 'spread',
              lineStyle: { opacity: 0 },
              showSymbol: false,
              silent: true,
              tooltip: { show: false },
            },
            {
              type: 'line',
              data: spreadHeight,
              stack: 'spread',
              lineStyle: { opacity: 0 },
              showSymbol: false,
              silent: true,
              tooltip: { show: false },
              areaStyle: { color: hexToRgba(options.color, 0.14) },
            },
          ]
        : []),
      bar
        ? {
            type: 'bar',
            data: values,
            barMaxWidth: 14,
            itemStyle: { color: options.color, borderRadius: [4, 4, 1, 1] },
          }
        : dot
        ? {
            type: 'line',
            data: values,
            showSymbol: true,
            // 默认会跟着日期标签一起抽稀，隔几天才画一个点。
            showAllSymbol: true,
            symbol: 'circle',
            symbolSize: values.length > 60 ? 4 : 7,
            itemStyle: { color: options.color },
            lineStyle: { width: 0 },
          }
        : {
            type: 'line',
            data: values,
            // 单调平滑：曲线不越过相邻两天的读数，不画出没测到过的高点和低点。
            smooth: 0.2,
            smoothMonotone: 'x',
            connectNulls: false,
            showSymbol: series.points.length <= 14,
            symbolSize: 5,
            itemStyle: { color: options.color },
            lineStyle: { width: 2.2, color: options.color, cap: 'round' },
            // 线下一层从上到下淡掉的光：有体积感，又不会被读成「面积」数据。有区间阴影时不叠。
            ...(hasSpread ? {} : {
              areaStyle: {
                color: {
                  type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
                  colorStops: [{ offset: 0, color: hexToRgba(options.color, 0.2) }, { offset: 1, color: hexToRgba(options.color, 0) }],
                },
              },
            }),
          },
    ],
  };
};

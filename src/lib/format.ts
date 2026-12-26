import { today as currentToday } from './currentDay';
import { displayDateTimeFormatter, parseDisplayDate, timeFormat } from './dateTime';
import { defineMessages, intlLocale, messagesOf } from '../i18n';
import type { FacePart } from './cards/faceValue';
import {
  bigDistanceThresholdMeters,
  distanceUnitLabel,
  shortDistanceUnitLabel,
  toBigDistance,
  toShortDistance,
} from './units';

export type HealthCategory = 'heart' | 'sleep' | 'activity';

/*
 * 这一层的占位文案。缺失值的说法必须跟着界面语言走，否则英文界面上会冒出
 * 「时长未知」这种半截中文——而这些恰恰是最需要看懂的字：它们说的是
 * 「这里没有数据」，不是「这里是 0」。
 */
const messages = defineMessages(
  {
    noUpdates: '暂无更新',
    noRecords: '暂无记录',
    timeUnknown: '时间未知',
    dateUnknown: '日期未知',
    durationUnknown: '时长未知',
    notRecorded: '未记录',
    today: '今天',
    yesterday: '昨天',
    duration: (hours: number, minutes: number) =>
      (hours > 0 ? `${hours} 小时 ${minutes} 分` : `${minutes} 分钟`),
    hourUnit: '小时',
    minuteUnit: '分',
    minutesUnit: '分钟',
  },
  {
    noUpdates: 'No updates yet',
    noRecords: 'No records yet',
    timeUnknown: 'Time unknown',
    dateUnknown: 'Date unknown',
    durationUnknown: 'Duration unknown',
    notRecorded: 'Not recorded',
    today: 'Today',
    yesterday: 'Yesterday',
    duration: (hours: number, minutes: number) =>
      (hours > 0 ? `${hours} hr ${minutes} min` : `${minutes} min`),
    hourUnit: 'h',
    minuteUnit: 'm',
    minutesUnit: 'min',
  },
  {
    noUpdates: 'Sin actualizaciones',
    noRecords: 'Sin registros',
    timeUnknown: 'Hora desconocida',
    dateUnknown: 'Fecha desconocida',
    durationUnknown: 'Duración desconocida',
    notRecorded: 'No registrado',
    today: 'Hoy',
    yesterday: 'Ayer',
    duration: (hours: number, minutes: number) =>
      (hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`),
    hourUnit: 'h',
    minuteUnit: 'min',
    minutesUnit: 'min',
  },
  'lib/format',
);

const copy = () => messagesOf(messages);

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const localDateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * 一个时刻的短说法：今天只写「今天 15:22」，昨天写「昨天 22:20」，更早的写「09-25 22:20」。
 * 给「最新一条样本在什么时候」这类提示用——比完整年月日时分好读，又不会把昨天说成今天。
 */
export const formatWhen = (value?: string | null, now = currentToday()): string | null => {
  if (!value) return null;
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return null;
  const time = displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit' }).format(date);
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (days === 0) return `${copy().today} ${time}`;
  if (days === 1) return `${copy().yesterday} ${time}`;
  const day = displayDateTimeFormatter({ month: '2-digit', day: '2-digit' }).format(date).replace(/\//g, '-');
  return `${day} ${time}`;
};

/** 一个日历日的短说法：今天、昨天，更早的写月日星期（不是今年才带年份）。 */
export const formatDay = (value: string, now = currentToday()): string => {
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return copy().dateUnknown;
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (days === 0) return copy().today;
  if (days === 1) return copy().yesterday;
  return formatDate(value, 'auto', now);
};

export const formatDateTime = (value?: string, empty = copy().noUpdates): string => {
  if (!value) return empty;
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return empty;
  return displayDateTimeFormatter({
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

export const formatFullDateTime = (value?: string, empty = copy().noRecords): string => {
  if (!value) return empty;
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return copy().timeUnknown;
  return displayDateTimeFormatter({
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

/**
 * 日期样式：short = 月日星期；long = 年月日星期全称；
 * dated = short 加年份（详情页页头）；auto = 不是今年才加年份（翻多年记录的列表）。
 */
export type DateStyle = 'short' | 'long' | 'dated' | 'auto';

export const formatDate = (value: string, style: DateStyle = 'short', now: Date = new Date()): string => {
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return copy().dateUnknown;
  if (style === 'long') {
    return displayDateTimeFormatter({
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    }).format(date);
  }
  const withYear = style === 'dated' || (style === 'auto' && date.getFullYear() !== now.getFullYear());
  return displayDateTimeFormatter({
    ...(withYear ? { year: 'numeric' as const } : {}),
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
};

export const formatTime = (value: string): string => {
  const date = parseDisplayDate(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit' }).format(date);
};

const periodFormatters = new Map<string, Intl.DateTimeFormat>();
/**
 * 中文的钟点按时段说：凌晨 1:07、早晨 9:31、晚上 10:57，而不是一律「上午 / 下午」。
 * 时段边界照日常说法：0–5 点凌晨、5–7 点清晨、7–10 点早晨、10–12 点上午、12 点中午、
 * 13–17 点下午、17–19 点傍晚、19–23 点晚上、23 点以后深夜。繁体字形相同，两种中文共用。
 */
const ZH_PERIODS: Array<[number, string]> = [[5, '凌晨'], [7, '清晨'], [10, '早晨'], [12, '上午'], [13, '中午'], [17, '下午'], [19, '傍晚'], [23, '晚上'], [24, '深夜']];
export const chineseClock = (date: Date): string => {
  const hour = date.getHours();
  const period = (ZH_PERIODS.find(([until]) => hour < until) ?? ZH_PERIODS[ZH_PERIODS.length - 1])[1];
  const shown = hour > 12 ? hour - 12 : hour;
  return `${period}${shown}:${String(date.getMinutes()).padStart(2, '0')}`;
};
/**
 * 带上午 / 下午的钟点，给跨午夜的睡眠阶段图用：一夜从前一晚 10 点睡到早上 5 点，
 * 24 小时制的 22:00、02:00 一路排下去，看不出哪段是前一天。设置里明确选了
 * 24 小时制就照它，其余（跟随地区、12 小时）一律带上 AM / PM。
 */
export const formatTimeWithPeriod = (value: string | number): string => {
  const date = typeof value === 'number' ? new Date(value) : parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  if (timeFormat.value === '24h') return displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit' }).format(date);
  const locale = intlLocale();
  if (locale.startsWith('zh')) return chineseClock(date);
  let formatter = periodFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
    periodFormatters.set(locale, formatter);
  }
  return formatter.format(date);
};

/**
 * 旁边已经画着月亮 / 太阳时用的钟点：不再写「晚上」「清晨」、AM / PM。12 还是 24 小时照用户的设置。
 */
export const formatClockFace = (value: string): string => {
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return displayDateTimeFormatter({ hour: 'numeric', minute: '2-digit' }).formatToParts(date)
    .filter((part) => part.type !== 'dayPeriod').map((part) => part.value).join('').trim();
};

export const formatDuration = (minutes?: number | null, empty = copy().durationUnknown): string => {
  if (!isFiniteNumber(minutes) || minutes < 0) return empty;
  const total = Math.round(minutes);
  return copy().duration(Math.floor(total / 60), total % 60);
};

/**
 * 时长拆成数字段 / 单位段（第三轮精修 B4）：`<DurationText>`、牌面、睡眠详情头部共用——数字大、单位小一号、不折行。
 * 英文写成 `8h 11m`。没有值返回 null（界面写「—」，不写 0）。
 */
export const formatDurationParts = (minutes?: number | null): FacePart[] | null => {
  if (!isFiniteNumber(minutes) || minutes < 0) return null;
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const c = copy();
  return hours > 0
    ? [{ n: String(hours) }, { u: c.hourUnit }, { n: String(rest) }, { u: c.minuteUnit }]
    : [{ n: String(rest) }, { u: c.minutesUnit }];
};

/** 距离拆成数字和单位（数字大、单位小的地方用）；没有就是 null。 */
export const formatDistanceParts = (meters?: number | null): { n: string; u: string } | null => {
  if (!isFiniteNumber(meters) || meters <= 0) return null;
  return meters >= bigDistanceThresholdMeters()
    ? { n: toBigDistance(meters).toFixed(2), u: distanceUnitLabel() }
    : { n: String(Math.round(toShortDistance(meters))), u: shortDistanceUnitLabel() };
};
export const formatDistance = (meters?: number, empty = copy().notRecorded): string => {
  const parts = formatDistanceParts(meters);
  return parts ? `${parts.n} ${parts.u}` : empty;
};

/** 建过的格式器留着用：新建一个要几十微秒，切到 6 个月时一次写上千个数，光这一样就占 50 ms。 */
const numberFormats = new Map<string, Intl.NumberFormat>();
const numberFormat = (locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat => {
  const key = options ? `${locale}|${JSON.stringify(options)}` : locale;
  let found = numberFormats.get(key);
  if (!found) numberFormats.set(key, found = new Intl.NumberFormat(locale, options));
  return found;
};
/**
 * 全应用唯一的数字写法（按界面语言分组）。俄语用 U+00A0、法语用 U+202F 当千位分隔，前者在 MiSans 里
 * 和普通空格一样宽，「1 709」看着像两个数；后者 MiSans 原本没有字形。统一换成 U+202F（窄不换行空格，
 * 字体子集借了细空格的字形，见 scripts/assets/subset-fonts.py）。
 */
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string =>
  numberFormat(intlLocale(), options).format(value).replace(/[  ]/g, ' ');

export const formatMetric = (value: number | undefined, digits = 0): string => {
  if (!isFiniteNumber(value)) return '—';
  return formatNumber(value, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
};

/**
 * 全应用唯一的字节写法：< 1 KiB 写 B，< 1 MiB 写整数 KB，< 1 GiB 写一位小数 MB，
 * 再往上两位小数 GB。没有值（null / NaN / ≤ 0）给 `empty`——调用方决定那是「—」、
 * 「未提供」还是「0 KB」。
 */
export const formatBytes = (bytes: number | null | undefined, empty = '—'): string => {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return empty;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

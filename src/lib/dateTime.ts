import { computed, ref } from 'vue';
import { defineMessages, intlLocale, messagesOf } from '../i18n';

export type TimeFormat = 'regional' | '12h' | '24h';
export type DateOrder = 'regional' | 'ymd' | 'dmy' | 'mdy';
export const TIME_FORMATS: readonly TimeFormat[] = ['regional', '12h', '24h'];
export const DATE_ORDERS: readonly DateOrder[] = ['regional', 'ymd', 'dmy', 'mdy'];
function saved<T extends string>(key: string, choices: readonly T[]): T {
  try {
    const value = localStorage.getItem(key) as T;
    if (choices.includes(value)) return value;
  } catch { /* Storage may be unavailable. */ }
  return choices[0]!;
}
const time = ref(saved('zeppbridge-time-format', TIME_FORMATS));
const order = ref(saved('zeppbridge-date-order', DATE_ORDERS));
export const timeFormat = computed(() => time.value);
export const dateOrder = computed(() => order.value);
export function setTimeFormat(value: TimeFormat) {
  if (!TIME_FORMATS.includes(value)) return;
  time.value = value;
  try { localStorage.setItem('zeppbridge-time-format', value); } catch { /* Session only. */ }
}
export function setDateOrder(value: DateOrder) {
  if (!DATE_ORDERS.includes(value)) return;
  order.value = value;
  try { localStorage.setItem('zeppbridge-date-order', value); } catch { /* Session only. */ }
}
/* 操作系统的区域格式（Windows「区域 → 格式」、macOS「语言与地区」、Linux LC_TIME），开机由后端探一次。
   「跟随系统地区」以前跟的其实是界面语言：英文界面的欧洲用户因此看到 MM/DD、12 小时制（2026-10 反馈）。
   探不到（浏览器预览、老后端）就是 null，退回界面语言，和以前一样。 */
const systemRegion = ref<string | null>(null);
export function setSystemRegion(value: string | null | undefined) {
  const tag = value?.trim().split('.')[0]?.split('@')[0]?.replace(/_/g, '-');
  try {
    systemRegion.value = tag ? Intl.getCanonicalLocales(tag)[0] ?? null : null;
  } catch {
    systemRegion.value = null;
  }
}

type ExplicitOrder = Exclude<DateOrder, 'regional'>;
const orderCache = new Map<string, ExplicitOrder>();
/** 某个区域把年月日排成什么顺序（数字日期）。 */
export function regionDateOrder(locale: string): ExplicitOrder {
  const cached = orderCache.get(locale);
  if (cached) return cached;
  const sequence = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(2001, 10, 22))
    .filter((part) => part.type === 'year' || part.type === 'month' || part.type === 'day')
    .map((part) => part.type[0])
    .join('');
  const found: ExplicitOrder = sequence === 'dmy' ? 'dmy' : sequence === 'mdy' ? 'mdy' : 'ymd';
  orderCache.set(locale, found);
  return found;
}

const words = defineMessages(
  { time: '时间格式', date: '日期格式', regional: '跟随系统地区', '12h': '12 小时', '24h': '24 小时', ymd: '年/月/日', dmy: '日/月/年', mdy: '月/日/年' },
  { time: 'Time format', date: 'Date format', regional: 'System region', '12h': '12-hour', '24h': '24-hour', ymd: 'Year/month/day', dmy: 'Day/month/year', mdy: 'Month/day/year' },
  { time: 'Formato de hora', date: 'Formato de fecha', regional: 'Región del sistema', '12h': '12 horas', '24h': '24 horas', ymd: 'Año/mes/día', dmy: 'Día/mes/año', mdy: 'Mes/día/año' },
  'lib/dateTime',
);
export const dateTimeLabels = computed(() => messagesOf(words));

/** Calendar dates are local dates; ISO timestamps retain their explicit offset. */
export function parseDisplayDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return new Date(value);
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date : new Date(NaN);
}

/** 显示用的格式器：调用点只用 format / formatToParts / resolvedOptions。 */
export type DisplayDateFormat = Pick<Intl.DateTimeFormat, 'format' | 'formatToParts' | 'resolvedOptions'>;

const DATE_PART = new Set<Intl.DateTimeFormatPartTypes>(['year', 'month', 'day']);
/* 数字日期之间的分隔符：斜杠、点、横线、空格这类才算；「年」「月」这种带字的不能挪到别的数字后面。 */
const NUMERIC_SEPARATOR = /^[\s./\-‐‑]+$/u;

/**
 * 按用户选的年月日顺序重排数字日期，其余部分（星期、时间、标点、文字）原样保留在界面语言里。
 * 以前是把整个格式器换成 sv-SE / en-GB / en-US 来借顺序——中文界面的星期因此变成瑞典语或英语。
 */
class OrderedDateFormat implements DisplayDateFormat {
  /* 界面语言本来就是这个顺序就沿用它的分隔符（中文 2026/12/09、韩语 2026. 12. 09.）；
     借来的年/月/日一律写 ISO 的横线，免得出现德语点号拼出的 2026.12.09。 */
  private readonly forceIsoDash: boolean;

  constructor(private readonly base: Intl.DateTimeFormat, private readonly order: ExplicitOrder) {
    this.forceIsoDash = order === 'ymd' && regionDateOrder(base.resolvedOptions().locale) !== 'ymd';
  }

  formatToParts(date?: Date | number): Intl.DateTimeFormatPart[] {
    const parts = this.base.formatToParts(date);
    const indices = parts.flatMap((part, index) => (DATE_PART.has(part.type) ? [index] : []));
    if (indices.length < 2) return parts;
    const first = indices[0]!;
    const last = indices[indices.length - 1]!;
    const run = parts.slice(first, last + 1);
    /* 日期中间夹着别的东西（星期、时间）或带字的分隔符，就不敢动，照界面语言原样给。 */
    if (run.some((part) => part.type !== 'literal' && !DATE_PART.has(part.type))) return parts;
    const separators = run.filter((part) => part.type === 'literal').map((part) => part.value);
    if (separators.some((value) => !NUMERIC_SEPARATOR.test(value))) return parts;
    const separator = this.forceIsoDash ? '-' : separators[0] ?? '/';
    const byType = new Map(run.filter((part) => DATE_PART.has(part.type)).map((part) => [part.type, part]));
    const ordered = [...this.order]
      .map((letter) => byType.get(letter === 'y' ? 'year' : letter === 'm' ? 'month' : 'day'))
      .filter((part): part is Intl.DateTimeFormatPart => Boolean(part));
    const rebuilt = ordered.flatMap((part, index) =>
      (index === 0 ? [part] : [{ type: 'literal' as const, value: separator }, part]));
    const tail = parts.slice(last + 1);
    /* 德语「12.09.」末尾那个点是分隔符的一部分，换成横线后不能留个孤点。 */
    if (this.forceIsoDash && tail[0]?.type === 'literal' && tail[0].value.startsWith('.')) {
      const rest = tail[0].value.replace(/^\.+/, '');
      if (rest) tail[0] = { type: 'literal', value: rest };
      else tail.shift();
    }
    /* 中文、日语的星期原本紧贴「12月9日」，换成数字后成了「09/12星期三」，中间补个空格。 */
    const head = parts.slice(0, first);
    const space = { type: 'literal' as const, value: ' ' };
    if (tail[0] && tail[0].type !== 'literal') tail.unshift(space);
    if (head.length && head[head.length - 1]!.type !== 'literal') head.push(space);
    return [...head, ...rebuilt, ...tail];
  }

  format(date?: Date | number): string {
    return this.formatToParts(date).map((part) => part.value).join('');
  }

  resolvedOptions(): Intl.ResolvedDateTimeFormatOptions {
    return this.base.resolvedOptions();
  }
}

/* dateStyle / timeStyle 不能和单项选项混用；要按顺序排数字日期，先拆成单项。 */
function expandStyles(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  const { dateStyle, timeStyle, ...rest } = options;
  const expanded: Intl.DateTimeFormatOptions = { ...rest };
  if (dateStyle) {
    Object.assign(expanded, { year: 'numeric', month: '2-digit', day: '2-digit' });
    if (dateStyle === 'full') expanded.weekday = 'long';
  }
  if (timeStyle) {
    Object.assign(expanded, { hour: 'numeric', minute: '2-digit' });
    if (timeStyle !== 'short') expanded.second = '2-digit';
    if (timeStyle === 'full' || timeStyle === 'long') expanded.timeZoneName = 'short';
  }
  return expanded;
}

/* Intl.DateTimeFormat 的构造在格式化热路径上很贵（locale 谈判 + 选项骨架
   解析）。键 = 界面语言 | 时间格式偏好 | 日期顺序偏好 | 选项序列化——这三个
   偏好都在键里，任何一项变化 key 自然换新，不用显式失效。 */
const formatterCache = new Map<string, DisplayDateFormat>();

/* 选项对象的键序由调用点写法决定；排序后序列化，同一组选项归到同一键。 */
const optionsKey = (options: Intl.DateTimeFormatOptions): string =>
  JSON.stringify(
    Object.keys(options)
      .sort()
      .map((name) => [name, (options as Record<string, unknown>)[name]]),
  );

/* 系统 hour12 只跟 OS 地区有关、与任何偏好无关——每个区域探一次记住即可。
   后端给了区域格式就按它；没给就退回 WebView 的默认语言。 */
const hour12Cache = new Map<string, boolean | undefined>();
const probeSystemHour12 = (): boolean | undefined => {
  const region = systemRegion.value ?? '';
  if (!hour12Cache.has(region)) {
    hour12Cache.set(region, new Intl.DateTimeFormat(region || undefined, { hour: 'numeric' }).resolvedOptions().hour12);
  }
  return hour12Cache.get(region);
};

/* 界面语言的语种 + 系统区域的国家，例如 en + pt-PT → en-PT。拼不出来就 undefined。 */
function blendLocale(language: string, systemLocale: string): string | undefined {
  try {
    const country = new Intl.Locale(systemLocale).region;
    if (!country) return undefined;
    return Intl.getCanonicalLocales(`${new Intl.Locale(language).language}-${country}`)[0];
  } catch {
    return undefined;
  }
}

/** Shared display policy. Never changes exported timestamps or source timezone semantics. */
export function displayDateTimeFormatter(options: Intl.DateTimeFormatOptions = {}): DisplayDateFormat {
  const key = `${intlLocale()}|${systemRegion.value ?? ''}|${time.value}|${order.value}|${optionsKey(options)}`;
  const cached = formatterCache.get(key);
  if (cached) return cached;
  let adjusted = { ...options };
  delete adjusted.hour12;
  if (adjusted.hour || adjusted.timeStyle) {
    if (time.value !== 'regional') adjusted.hourCycle = time.value === '12h' ? 'h12' : 'h23';
    else if (systemRegion.value) adjusted.hour12 = probeSystemHour12();
  }
  /* 语言永远是界面语言：月名、星期、上午下午都跟它走，日期顺序只决定数字怎么排。 */
  let region: string = intlLocale();
  /* 葡萄牙的 CLDR「短」星期是整个词（quinta、sábado），一周七格放不下；巴西那份才是三个字母的缩写，日期顺序两边一样。 */
  if (region === 'pt-PT' && adjusted.weekday === 'short') region = 'pt-BR';
  /* 「跟随系统地区」且系统区域的数字日期顺序和界面语言不同（英文界面 + 葡萄牙区域）：按系统区域的顺序排，
     字（月名、星期）仍跟界面语言——先试「界面语言 + 区域国家」（en-PT），CLDR 有这一组就用它；
     没有的话只给纯数字的格式换顺序，带字的格式照界面语言原样。 */
  let effectiveOrder: DateOrder = order.value;
  if (effectiveOrder === 'regional' && systemRegion.value) {
    const wanted = regionDateOrder(systemRegion.value);
    if (wanted !== regionDateOrder(region)) {
      const blended = blendLocale(region, systemRegion.value);
      const hasWords = Boolean(adjusted.weekday || adjusted.dateStyle || adjusted.era)
        || ['short', 'long', 'narrow'].includes(String(adjusted.month));
      if (blended && regionDateOrder(blended) === wanted) region = blended;
      else if (!hasWords) effectiveOrder = wanted;
    }
  }
  let formatter: DisplayDateFormat;
  if (effectiveOrder !== 'regional' && (adjusted.day || adjusted.dateStyle)) {
    /* 手选了顺序：月份一律写成数字，不然「12月9日」这种带字的日期没法按日/月/年排。 */
    adjusted = expandStyles(adjusted);
    adjusted.month = '2-digit';
    adjusted.day = '2-digit';
    formatter = new OrderedDateFormat(new Intl.DateTimeFormat(region, adjusted), effectiveOrder);
  } else {
    formatter = new Intl.DateTimeFormat(region, adjusted);
  }
  formatterCache.set(key, formatter);
  return formatter;
}

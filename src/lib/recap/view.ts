/* 年度回顾：后端给的原始数字 → 牌面和分享图上的字。两边用同一份，看到什么就分享什么。
 * 没有数据的项不进列表，牌面上就没有那一行；一张牌一行都没有，那张牌就不发。 */
import { displayDateTimeFormatter } from '../dateTime';
import { formatDurationParts, formatNumber } from '../format';
import { sportOf, type Sport } from '../cards/hands/sport';
import { bigDistanceThresholdMeters, distanceUnitLabel, elevationUnitLabel, shortDistanceUnitLabel, toBigDistance, toElevation, toShortDistance } from '../units';
import { CLIMB_MIN, dive, LAPS, laps, nonstop, pickFeats, RIVERS, ROUTES, rung, type FeatId } from './feats';
import { climbed, PEAKS } from './climb';
import { locale } from '../../i18n';
import { ALLROUND_SHARE, longestRun, recapTrait, VERDICT_MIN_WORKOUTS, type Trait } from './trait';
import type { RecapText } from '../../components/recap/recap.i18n';
import type { FacePart } from '../cards/faceValue';
import type { RecapWorkout, YearRecap } from '../../types/recap';

export type DayPart = 'dawn' | 'morning' | 'noon' | 'evening' | 'night' | 'midnight';
export type RecapCardId = 'cover' | 'places' | 'numbers' | FeatId | 'records' | 'body' | 'part' | 'poster';

/** `parts`：时长拆成数字和单位，牌面上单位小一号。 */
export interface Stat { key: string; value: string; unit: string; label: string; parts?: FacePart[] }
export interface RecordRow { key: string; label: string; value: string; date: string; workoutId: string | null }
export interface SportTally { sport: Sport; label: string; color: string; count: number }
export interface DayCell { date: string; month: number; day: number; week: number; weekday: number; color: string | null; future: boolean }

/** 运动大类的颜色：回顾里的牌和分享图都是深底，用同一组。 */
export const SPORT_COLORS: Record<Sport, string> = {
  run: '#F0564A', hike: '#F29B45', ride: '#4DB87E', strength: '#98A2B3', swim: '#9A7CF0', mobility: '#E88BB5', other: '#5AA7E6',
};
/** 一项运动（或者爬升）自己的那张牌：`line` 说到了哪，`rest` 说还差多少，`extra` 是最长的一次。 */
export interface Feat { title: string; value: string; unit: string; line: string; rest: string; extra: string; amount: number }
const RECORD_ROWS = 4;
/** 连着一周以上才配皇冠。 */
const CROWN_DAYS = 7;

const partOf = (from: number): DayPart => {
  if (from >= 4 && from < 7) return 'dawn';
  if (from >= 7 && from < 11) return 'morning';
  if (from >= 11 && from < 15) return 'noon';
  if (from >= 15 && from < 19) return 'evening';
  if (from >= 19 && from < 22) return 'night';
  return 'midnight';
};

/** 出门最集中的连续两小时；跨午夜也算。 */
export const busiestWindow = (hours: readonly number[]) => {
  const total = hours.reduce((sum, n) => sum + n, 0);
  if (total < VERDICT_MIN_WORKOUTS) return null;
  let from = 0;
  let best = -1;
  hours.forEach((count, hour) => {
    const pair = count + (hours[(hour + 1) % 24] ?? 0);
    if (pair > best) { best = pair; from = hour; }
  });
  return { from, to: (from + 2) % 24, share: best / total, part: partOf(from) };
};

/** 能装下九成五运动的最短一段；`wrap` 允许跨午夜。 */
const shortestSpan = (hours: readonly number[], wrap: boolean) => {
  const enough = hours.reduce((sum, n) => sum + n, 0) * 0.95;
  for (let length = 1; length < 24; length += 1) {
    let from = 0;
    let best = -1;
    for (let start = 0; start < (wrap ? 24 : 25 - length); start += 1) {
      let inside = 0;
      for (let step = 0; step < length; step += 1) inside += hours[(start + step) % 24] ?? 0;
      if (inside > best) { best = inside; from = start; }
    }
    if (best >= enough) return { from, length };
  }
  return { from: 0, length: 24 };
};
/** 时段图画哪一段：大多数人不在凌晨运动，从 0 点画到 24 点两头都是空的。至少画 8 小时。
 *  真在半夜前后运动的才跨午夜画；早晚各练一次的人仍从早画到晚。 */
export const activeSpan = (hours: readonly number[]) => {
  const flat = shortestSpan(hours, false);
  const round = shortestSpan(hours, true);
  const wrapped = round.length * 2 < flat.length;
  const { from, length } = wrapped ? round : flat;
  const wide = Math.max(8, length);
  const start = from - Math.floor((wide - length) / 2);
  return { from: wrapped ? (start + 24) % 24 : Math.min(24 - wide, Math.max(0, start)), length: wide };
};
const TICK_STEP = (length: number) => (length <= 9 ? 2 : length <= 13 ? 3 : length <= 18 ? 4 : 6);

const compact = (value: number) => (value < 100_000
  ? formatNumber(Math.round(value))
  : formatNumber(value, { notation: 'compact', maximumSignificantDigits: 3 }));
const distance = (meters: number) => {
  if (meters < bigDistanceThresholdMeters()) return { value: formatNumber(Math.round(toShortDistance(meters))), unit: shortDistanceUnitLabel() };
  const big = toBigDistance(meters);
  return { value: formatNumber(big, { maximumFractionDigits: big < 100 ? 1 : 0 }), unit: distanceUnitLabel() };
};
const joined = (part: { value: string; unit: string }) => `${part.value} ${part.unit}`;
const duration = (seconds: number) => (formatDurationParts(seconds / 60) ?? []).map((part) => part.n ?? part.u).join(' ');
const parse = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
};

export const buildRecapView = (recap: YearRecap, t: RecapText) => {
  const monthDay = displayDateTimeFormatter({ month: 'long', day: 'numeric' });
  const shortDay = displayDateTimeFormatter({ month: 'short', day: 'numeric' });
  const clock = displayDateTimeFormatter({ hour: 'numeric', minute: '2-digit' });
  const count = (n: number) => formatNumber(n);

  const tally = new Map<Sport, { count: number; meters: number; seconds: number; longest: RecapWorkout | null }>();
  for (const kind of recap.kinds) {
    const sport = sportOf(kind.kind);
    const now = tally.get(sport) ?? { count: 0, meters: 0, seconds: 0, longest: null };
    const longer = kind.longest && (kind.longest.distance_m ?? 0) > (now.longest?.distance_m ?? 0) ? kind.longest : now.longest;
    tally.set(sport, { count: now.count + kind.count, meters: now.meters + kind.distance_m, seconds: now.seconds + kind.seconds, longest: longer });
  }
  const sports = [...tally].sort((a, b) => b[1].count - a[1].count);
  const legend: SportTally[] = sports.map(([sport, item]) => ({ sport, label: t.sport[sport], color: SPORT_COLORS[sport], count: item.count }));

  const travelled: Stat[] = [
    ...(recap.distance_m ? [{ key: 'distance', ...distance(recap.distance_m), label: t.distance }] : []),
    ...(recap.ascent_m ? [{ key: 'ascent', value: formatNumber(Math.round(toElevation(recap.ascent_m))), unit: elevationUnitLabel(), label: t.ascent }] : []),
    ...(recap.calories ? [{ key: 'calories', value: formatNumber(recap.calories), unit: 'kcal', label: t.calories }] : []),
  ];
  const totals: Stat[] = recap.workouts ? [
    { key: 'workouts', value: count(recap.workouts), unit: '', label: t.workouts },
    ...(recap.seconds ? [{ key: 'moving', value: count(Math.round(recap.seconds / 3600)), unit: formatDurationParts(60)?.[1]?.u ?? 'h', label: t.moving }] : []),
    { key: 'active', value: count(recap.active_days), unit: '', label: t.activeDays },
    { key: 'sports', value: count(recap.kinds.length), unit: '', label: t.sports },
  ] : [];
  const body: Stat[] = [
    ...(recap.steps_total ? [{ key: 'steps', value: compact(recap.steps_total), unit: '', label: t.steps }] : []),
    ...(recap.sleep_avg_minutes ? [{ key: 'sleep', value: duration(recap.sleep_avg_minutes * 60), parts: formatDurationParts(recap.sleep_avg_minutes) ?? undefined, unit: '', label: t.avgNight }] : []),
    ...(recap.resting_hr_avg ? [{ key: 'rhr', value: count(Math.round(recap.resting_hr_avg)), unit: 'bpm', label: t.restingHr }] : []),
    ...(recap.data_days ? [{ key: 'days', value: count(recap.data_days), unit: '', label: t.dataDays }] : []),
  ];

  const row = (key: string, label: string, workout: RecapWorkout, value: string): RecordRow => ({ key, label, value, date: shortDay.format(parse(workout.date)), workoutId: workout.workout_id });
  const allRecords: RecordRow[] = [
    ...sports.filter(([, item]) => item.longest?.distance_m)
      .map(([sport, item]) => row(sport, t.longestOf[sport], item.longest!, joined(distance(item.longest!.distance_m!)))),
    ...(recap.most_ascent?.ascent_m ? [row('ascent', t.mostAscent, recap.most_ascent, `${formatNumber(Math.round(toElevation(recap.most_ascent.ascent_m)))} ${elevationUnitLabel()}`)] : []),
    ...(recap.longest_time?.seconds ? [row('time', t.longestTime, recap.longest_time, duration(recap.longest_time.seconds))] : []),
    ...(recap.best_steps ? [{ key: 'steps', label: t.bestSteps, value: `${count(recap.best_steps.value)} ${t.stepsUnit}`, date: shortDay.format(parse(recap.best_steps.date)), workoutId: null }] : []),
  ];
  const isSport = (record: RecordRow) => (sports as [string, unknown][]).some(([sport]) => sport === record.key);
  const records = [...allRecords.filter(isSport).slice(0, 3), ...allRecords.filter((record) => !isSport(record))].slice(0, RECORD_ROWS);

  const byDay = new Map(recap.days.map((day) => [day.date, SPORT_COLORS[sportOf(day.kind)]]));
  const first = new Date(recap.year, 0, 1);
  const offset = (first.getDay() + 6) % 7;
  const cells: DayCell[] = [];
  for (let date = new Date(first), index = 0; date.getFullYear() === recap.year; date.setDate(date.getDate() + 1), index += 1) {
    const key = `${recap.year}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    cells.push({
      date: key, month: date.getMonth(), day: date.getDate(), week: Math.floor((offset + index) / 7), weekday: (offset + index) % 7,
      color: byDay.get(key) ?? null, future: key > recap.to,
    });
  }

  const window = busiestWindow(recap.start_hours);
  /* 2024-01-01 只借来写钟点。 */
  const at = (hour: number) => clock.format(new Date(2024, 0, 1, hour));
  const percent = (share: number) => formatNumber(share, { style: 'percent', maximumFractionDigits: 0 });
  const traitLine = ({ key, value, sport }: Trait) => {
    switch (key) {
      case 'streak': return t.bestStreak(value);
      case 'weekend': return t.weekendLine(percent(value));
      case 'climb': return t.climbLine(`${formatNumber(Math.round(toElevation(value)))} ${elevationUnitLabel()}`);
      case 'long': return t.longLine(duration(value));
      case 'allround': return t.allroundLine(value, percent(ALLROUND_SHARE));
      case 'focus': return t.focusLine(t.sport[sport ?? 'other'], percent(value));
    }
  };
  const trait = recapTrait(recap);
  const span = activeSpan(recap.start_hours);
  const step = TICK_STEP(span.length);
  const part = window && {
    key: window.part,
    title: trait ? t.bothTitle(t.partTitle[window.part], t.trait[trait.key]) : t.partTitle[window.part],
    trait: trait?.key ?? null,
    /** 为什么是你：有特点就说那个特点，没有就说出门时间（牌上那条 24 小时也在说它）。 */
    why: trait ? traitLine(trait) : t.partLine(percent(window.share), at(window.from), at(window.to)),
    day: {
      hours: Array.from({ length: span.length }, (_, index) => {
        const hour = (span.from + index) % 24;
        return { hour, count: recap.start_hours[hour] ?? 0, on: hour === window.from || hour === (window.from + 1) % 24 };
      }),
      ticks: Array.from({ length: Math.floor(span.length / step) + 1 }, (_, index) => ({ at: index * step / span.length, label: at((span.from + index * step) % 24) })),
    },
  };
  /* 练得最多的几项和爬升各一张牌：拿人人都知道的东西来比。 */
  const china = locale.value === 'zh';
  const { feat } = t;
  const times = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
  const hourUnit = formatDurationParts(60)?.[1]?.u ?? 'h';
  const sayings: Record<FeatId, (amount: number) => [string, string]> = {
    run: (meters) => {
      const route = china ? ROUTES.china : ROUTES.europe;
      const { reached, next, gap } = rung(route, meters);
      return [reached && reached !== route[0] ? feat.runTo(feat.stop[route[0]!.key], feat.stop[reached.key]) : '', next ? feat.runGap(feat.stop[next.key], joined(distance(gap))) : ''];
    },
    ride: (meters) => {
      const { reached, next, gap, times: n } = rung(RIVERS, meters);
      if (!next) return [n < 1.05 ? feat.rideTo(feat.river.yangtze) : feat.rideTimes(feat.river.yangtze, times(n)), ''];
      return [reached ? feat.rideTo(feat.river[reached.key]) : '', feat.rideGap(feat.river[next.key], joined(distance(gap)))];
    },
    swim: (meters) => {
      const { stage, trips, gap } = dive(meters);
      const left = joined(distance(gap));
      if (stage === 'trips') return [feat.swimTrips(trips), feat.swimTripsGap(left, trips + 1)];
      if (stage === 'floor') return [feat.swimFloor, feat.swimBackGap(left)];
      return stage === 'titanic' ? [feat.swimTitanic, feat.swimFloorGap(left)] : ['', feat.swimTitanicGap(left)];
    },
    hike: (meters) => { const { done, gap } = laps(meters, china ? LAPS.westLake : LAPS.centralPark); return [feat.hikeLaps(done), feat.hikeGap(joined(distance(gap)), done + 1)]; },
    strength: (seconds) => { const { done, gap } = nonstop(seconds); return [done ? feat.strengthDays(done) : '', feat.strengthGap(`${count(Math.ceil(gap / 3600))} ${hourUnit}`, done + 1)]; },
    climb: (meters) => {
      const { done, next } = climbed(meters);
      const top = PEAKS[PEAKS.length - 1]!.meters;
      const reached = done[done.length - 1];
      if (!next) return [meters < top * 1.05 ? feat.climbOver(feat.peak.everest) : feat.climbTimes(times(meters / top)), ''];
      const gap = Math.round(toElevation(next.meters)) - Math.round(toElevation(meters));
      return [reached ? feat.climbOver(feat.peak[reached.key]) : '', feat.climbGap(feat.peak[next.key], `${formatNumber(gap)} ${elevationUnitLabel()}`)];
    },
  };
  const feats: Partial<Record<FeatId, Feat>> = {};
  const picked = pickFeats(sports.map(([sport, item]) => ({ sport, ...item })));
  for (const sport of picked) {
    const item = tally.get(sport)!;
    const amount = sport === 'strength' ? item.seconds : item.meters;
    const [line, rest] = sayings[sport](amount);
    const far = item.longest?.distance_m && sport !== 'strength' ? feat.longest(joined(distance(item.longest.distance_m)), shortDay.format(parse(item.longest.date))) : '';
    const lead = sport === 'strength' ? { value: count(Math.round(amount / 3600)), unit: hourUnit } : distance(amount);
    feats[sport] = { title: t.sport[sport], ...lead, line, rest, extra: far || feat.sessions(count(item.count)), amount };
  }
  if ((recap.ascent_m ?? 0) >= CLIMB_MIN) {
    const amount = recap.ascent_m!;
    const [line, rest] = sayings.climb(amount);
    feats.climb = { title: t.climb, value: formatNumber(Math.round(toElevation(amount))), unit: elevationUnitLabel(), line, rest, extra: '', amount };
  }
  /* 有自己牌的运动，最长的一次写在那张上；「年度之最」只留别的，不够两行就不发。海报仍用完整的那份。 */
  const topRecords = allRecords.filter((record) => !(picked as string[]).includes(record.key)).slice(0, RECORD_ROWS);

  const { places } = recap;
  const streak = longestRun(recap.days.map((day) => day.date));
  /* 整句照各语言的语序，只把数字拆出来放大。 */
  const [before = '', after = ''] = t.bestStreak(streak.days).split(String(streak.days));

  const cards: RecapCardId[] = [
    'cover',
    ...(places.tracks ? ['places' as const] : []),
    ...(totals.length ? ['numbers' as const] : []),
    ...picked,
    ...(feats.climb ? ['climb' as const] : []),
    ...(topRecords.length > (picked.length ? 1 : 0) ? ['records' as const] : []),
    ...(body.length ? ['body' as const] : []),
    ...(part ? ['part' as const] : []),
    'poster',
  ];
  return {
    year: recap.year,
    title: t.title(recap.year),
    range: t.range(monthDay.format(parse(recap.from)), monthDay.format(parse(recap.to))),
    cards,
    places: { cells: places.cells, tracks: places.tracks, count: { big: count(places.places), small: t.placeUnit(places.places === 1) }, tracksText: t.tracks(count(places.tracks)) },
    travelled, totals, body, records, topRecords, legend, cells, part, feats, china,
    asleep: recap.sleep_avg_minutes && recap.sleep_nights >= 100 ? t.asleep(count(Math.round(recap.sleep_avg_minutes * recap.sleep_nights / 1440))) : '',
    recorded: recap.data_days ? t.recordedLine(count(recap.data_days)) : '',
    streak: streak.days >= 2 ? { ...streak, before, after, crowned: streak.days >= CROWN_DAYS } : null,
    months: Array.from({ length: 12 }, (_, month) => displayDateTimeFormatter({ month: 'short' }).format(new Date(recap.year, month, 1))),
  };
};
export type RecapView = ReturnType<typeof buildRecapView>;

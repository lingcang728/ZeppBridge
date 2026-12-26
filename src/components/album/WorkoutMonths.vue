<script setup lang="ts">
/* 运动列表的「月」：真正的月历，哪天练、哪天歇一眼看得见。有路线画路线，没有就放实物图，下面写练了几分钟。
   一天最多画三样（最长的三次），多出来的写 +n。点一天回到「日」里那一条。
   月名下面四项合计，各自和上个月比；这个月没过完，只比上个月同样的几天。
   合计用后端按月汇总的（列表是分页读的，自己加会少）。 */
import { computed } from 'vue';
import { intlLocale, useMessages } from '../../i18n';
import { albumMessages } from './album.i18n';
import { daySpan } from './weekSpan';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDate, formatDuration, formatDurationParts, formatNumber } from '../../lib/format';
import { distanceUnitLabel, toBigDistance } from '../../lib/units';
import { localDay, monthBaseline, previousMonth, type WorkoutPeriod } from '../../lib/album/album';
import { dateOfDay, leading, weekdayOf, type EntryGroup } from '../../lib/album/workoutAlbum';
import type { RouteShape } from '../../types/album';
import DurationText from '../DurationText.vue';
import ObjectArt from '../art/ObjectArt.vue';
import RouteGlyph from './RouteGlyph.vue';

const props = defineProps<{ groups: readonly EntryGroup[]; periods: WorkoutPeriod[]; shapes: Map<string, RouteShape> }>();
const emit = defineEmits<{ pick: [id: string] }>();

const t = useMessages(albumMessages);
const today = localDay(new Date().toISOString());
const minuteUnit = computed(() => formatDurationParts(0)?.[1]?.u ?? '');
// 2024-01-01 是周一。
const weekdays = computed(() => { const format = displayDateTimeFormatter({ weekday: 'short' }); return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, 1 + i))); });
// 中文的 long 单写月份是「十二月」，带年又是「2025年12月」；用 short 两处都是数字。
const longMonth = computed(() => (intlLocale().startsWith('zh') ? 'short' as const : 'long' as const));
const monthName = (key: string, year: boolean) => displayDateTimeFormatter({ month: longMonth.value, ...(year ? { year: 'numeric' as const } : {}) }).format(dateOfDay(`${key}-01`));

interface Fact { key: string; label: string; value: string; unit?: string; minutes?: number; change: { text: string; up: boolean } | null }
/* 差值拿两边各自取整后的数相减，和上面写的数字对得上；一样就不写。 */
const change = (now: number, before: number | null | undefined, write: (gap: number) => string) => {
  if (before === null || before === undefined || now === before) return null;
  return { text: `${now > before ? '+' : '−'}${write(Math.abs(now - before))}`, up: now > before };
};
const factsOf = (period: WorkoutPeriod): Fact[] => {
  const before = monthBaseline(props.periods, period.key, today);
  const far = (meters: number) => Math.round(toBigDistance(meters));
  const long = (seconds: number) => Math.round(seconds / 60);
  return [
    { key: 'count', label: t.value.count, value: formatNumber(period.count), change: change(period.count, before?.count, formatNumber) },
    { key: 'days', label: t.value.activeDays, value: period.active_days === null ? '—' : formatNumber(period.active_days), change: period.active_days === null ? null : change(period.active_days, before?.active_days, formatNumber) },
    { key: 'distance', label: t.value.distance, value: formatNumber(far(period.distance_m)), unit: distanceUnitLabel(), change: change(far(period.distance_m), before && far(before.distance_m), (gap) => `${formatNumber(gap)} ${distanceUnitLabel()}`) },
    { key: 'duration', label: t.value.duration, value: '', minutes: long(period.duration_s), change: change(long(period.duration_s), before && long(before.duration_s), (gap) => formatDuration(gap)) },
  ];
};
/** 右上角写和哪几天比；没得比就不写。 */
const versusOf = (key: string) => {
  if (!monthBaseline(props.periods, key, today)) return '';
  const previous = previousMonth(key);
  if (key !== today.slice(0, 7)) return t.value.vsMonth(monthName(previous, false));
  const [y, m] = previous.split('-').map(Number) as [number, number];
  const last = Math.min(Number(today.slice(8)), new Date(y, m, 0).getDate());
  return t.value.vsMonth(daySpan(`${previous}-01`, `${previous}-${String(last).padStart(2, '0')}`));
};
const months = computed(() => props.groups.map((group) => {
  const [y, m] = group.key.split('-').map(Number) as [number, number];
  const period = props.periods.find((each) => each.key === group.key);
  const byDay = new Map(group.days.map((day) => [day.day, day]));
  const cells = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
    const key = `${group.key}-${String(i + 1).padStart(2, '0')}`;
    const day = byDay.get(key);
    const base = { key, date: i + 1, col: i ? undefined : weekdayOf(key) + 1 };
    if (!day) return { ...base, first: '', shown: [], more: 0, minutes: 0, label: '' };
    const shown = leading(day.entries);
    return {
      ...base, first: day.entries[day.entries.length - 1]!.id, shown, more: day.entries.length - shown.length, minutes: Math.max(1, Math.round(day.minutes)),
      label: `${formatDate(day.entries[0]!.start, 'auto')} · ${[...day.entries].reverse().map((entry) => entry.title).join(' / ')}`,
    };
  });
  return {
    group, period, marks: group.days.flatMap((day) => leading(day.entries).map((entry) => entry.id)),
    key: group.key, cells, minutes: group.minutes, facts: period ? factsOf(period) : null, versus: versusOf(group.key),
    title: monthName(group.key, y !== new Date().getFullYear()),
  };
}));
</script>

<template>
  <div class="workout-months">
    <section v-for="month in months" :key="month.key" v-memo="[month.group, month.period, month.versus, month.title, minuteUnit, distanceUnitLabel(), ...month.marks.map((id) => shapes.get(id))]" class="album-card" :data-timeline="month.key" :data-album-month="month.key">
      <header class="cap" data-late>
        <h2>{{ month.title }}</h2>
        <span v-if="month.versus" class="versus">{{ month.versus }}</span>
        <b v-if="!month.facts"><DurationText :minutes="month.minutes" /></b>
      </header>
      <div v-if="month.facts" class="tally" data-late>
        <dl>
          <div v-for="fact in month.facts" :key="fact.key">
            <dt>{{ fact.label }}</dt>
            <dd class="much"><DurationText v-if="fact.minutes !== undefined" :minutes="fact.minutes" /><template v-else>{{ fact.value }}<small v-if="fact.unit" class="unit">{{ fact.unit }}</small></template></dd>
            <dd v-if="fact.change" :class="['change', { up: fact.change.up }]">{{ fact.change.text }}</dd>
          </div>
        </dl>
      </div>
      <div class="cal wd" data-late aria-hidden="true"><span v-for="name in weekdays" :key="name">{{ name }}</span></div>
      <div class="cal days">
        <template v-for="cell in month.cells" :key="cell.key">
          <button v-if="cell.first" type="button" :class="['cell', 'on', { now: cell.key === today }]" :style="{ gridColumnStart: cell.col }" data-album-item data-plate
            :data-album-id="cell.first" :data-album-day="cell.key" :aria-label="cell.label" :title="cell.label" @click="emit('pick', cell.first)">
            <em data-late>{{ cell.date }}</em>
            <em v-if="cell.more" class="more" data-late>+{{ cell.more }}</em>
            <span :class="['pic', `n${cell.shown.length}`]">
              <template v-for="entry in cell.shown" :key="entry.id">
                <RouteGlyph v-if="shapes.get(entry.id)" class="way" :data-fly="`r:${entry.id}`" :style="{ color: entry.tone }" :shape="shapes.get(entry.id)!" />
                <ObjectArt v-else :data-fly="`a:${entry.id}`" :name="entry.art" :size="40" flat />
              </template>
            </span>
            <small data-late>{{ cell.minutes }}<span>{{ minuteUnit }}</span></small>
          </button>
          <span v-else :class="['cell', { now: cell.key === today }]" :style="{ gridColumnStart: cell.col }" :data-album-day="cell.key"><em data-late>{{ cell.date }}</em></span>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped src="./workoutAlbum.css"></style>
<style scoped>
.workout-months { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr)); gap: 18px; }
.album-card { display: flex; flex-direction: column; padding: 18px 20px 20px; contain-intrinsic-size: auto 720px; }
.cap h2 { font-size: var(--fs-2xl); }
.unit { margin-left: 2px; }
.versus { color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.tally { margin: 12px 0 6px; padding: 12px 0; container-type: inline-size; border-block: 1px solid color-mix(in srgb, var(--ink) 7%, transparent); }
.tally dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 12px; margin: 0; }
.tally dl > div { display: grid; align-content: start; justify-items: start; gap: 3px; min-width: 0; }
.tally dt { color: var(--muted); font-size: var(--fs-xs); }
.tally dd { margin: 0; font-family: var(--font-num); font-variant-numeric: tabular-nums; white-space: nowrap; }
.much { color: var(--ink); font-size: var(--fs-xl); font-weight: 700; line-height: 1.2; }
.much small, .much :deep(small) { color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-xs); font-weight: 400; }
.change { padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); font-size: var(--fs-xs); font-weight: 650; }
.change.up { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
@container (max-width: 520px) { .tally dl { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.wd { margin: 10px 0 6px; color: var(--subtle); font-size: var(--fs-2xs); text-align: center; }
.days { flex: 1; grid-auto-rows: minmax(88px, 1fr); }
.cell { position: relative; display: grid; grid-template-rows: minmax(0, 1fr) auto; place-items: center; min-width: 0; padding: 7px 4px 5px; border: 0; border-radius: 14px; background: none; color: var(--ink); font: inherit; }
.cell > em { position: absolute; top: 5px; left: 8px; color: var(--subtle); font-family: var(--font-num); font-size: var(--fs-2xs); font-style: normal; font-variant-numeric: tabular-nums; }
.cell > .more { right: 7px; left: auto; }
.cell.on { cursor: pointer; transition: translate 260ms var(--ease-out); }
.cell.on::before { position: absolute; inset: 0; content: ''; border-radius: inherit; background: color-mix(in srgb, var(--ink) 5.5%, transparent); transition: background var(--dur-fast) ease; }
.cell.on > * { z-index: 1; }
.cell.on:hover { translate: 0 -2px; }
.cell.on:hover::before { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.cell.on:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.cell.now { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 60%, transparent); }
.cell.now > em:first-child { color: var(--accent); font-weight: 700; }
.pic { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 0; padding-top: 11px; }
.way { width: 58px; height: 42px; }
.n2 .way { width: 32px; height: 32px; }
.n2 :deep(.object-art) { width: 34px; height: 34px; }
.pic.n3 { gap: 1px; }
.n3 .way, .n3 :deep(.object-art) { width: 27px; height: 27px; }
.cell small { font-family: var(--font-num); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; line-height: 1.2; white-space: nowrap; }
.cell small span { margin-left: 2px; color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-2xs); }
@media (max-width: 680px) {
  .workout-months { gap: 14px; }
  .album-card { padding: 16px 14px; }
  .cal { gap: 4px; }
  .days { grid-auto-rows: minmax(82px, 1fr); }
  .cell { padding-inline: 2px; }
  .pic { padding-top: 14px; }
  .cell > em { top: 3px; left: 5px; }
  .way { width: 44px; height: 36px; }
  .pic :deep(.object-art) { width: 34px; height: 34px; }
  .n2 .way, .n2 :deep(.object-art) { width: 25px; height: 26px; }
  .n3 .way, .n3 :deep(.object-art) { width: 20px; height: 20px; }
}
/* 手机宽度：一格只有四十来像素，图叠着放、单位收掉（悬停和读屏里有全句）。 */
@media (max-width: 480px) {
  .cell small span { display: none; }
  .pic.n2, .pic.n3 { gap: 0; }
  .n2 .way, .n2 :deep(.object-art) { width: 19px; height: 22px; }
  .n3 .way, .n3 :deep(.object-art) { width: 14px; height: 18px; }
}
@media (prefers-reduced-motion: reduce) { .cell.on { transition: none; } }
</style>

<script setup lang="ts">
/* 运动列表的「日」：一周一张卡，同一天只写一次日期，一行一次运动。
   同一天同类型的几次压成一行，点一下在原地展开每一次（选择记录时全部摊开）。
   选择时整行都能点，点和拖选的规则在列表页（WorkoutList.vue）。 */
import { computed } from 'vue';
import { flowIn, flowOut } from '../../lib/motion/foldFlow';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDate, formatTime } from '../../lib/format';
import { localDay } from '../../lib/album/album';
import { dateOfDay, monthKey, openKey, type EntryGroup, type WorkoutEntry } from '../../lib/album/workoutAlbum';
import type { RouteShape } from '../../types/album';
import DurationText from '../DurationText.vue';
import WorkoutRow from './WorkoutRow.vue';
import { weekSpan } from './weekSpan';

const props = defineProps<{
  groups: readonly EntryGroup[];
  shapes: Map<string, RouteShape>;
  selecting: boolean;
  selected: Set<string>;
  /** 看的是已隐藏的记录：不进详情。 */
  hidden: boolean;
  /** 这一组还没读全（底下还有更早的），先不写合计。 */
  partial?: string | null;
  /** 展开着的那几条（openKey）。 */
  opened: Set<string>;
}>();
const emit = defineEmits<{ 'row-down': [event: PointerEvent, index: number]; check: [index: number]; toggle: [key: string] }>();

const today = localDay(new Date().toISOString());
const weekday = computed(() => displayDateTimeFormatter({ weekday: 'short' }));
const linkOf = (entry: WorkoutEntry) => (props.hidden || props.selecting || entry.parts.length > 1 ? undefined : { name: 'WorkoutDetail', params: { workoutId: entry.id } });
const isOpen = (entry: WorkoutEntry) => props.opened.has(openKey(entry));
/** 这张卡画出来的样子由什么决定：没变就不重画（勾一条、展开一条只动那一张）。 */
const memo = (group: EntryGroup) => [group, weekday.value, props.selecting, props.hidden, group.key === props.partial,
  ...group.days.flatMap((day) => day.entries.flatMap((entry) => [props.selecting && props.selected.has(entry.id), entry.parts.length > 1 && isOpen(entry), ...entry.parts.map((part) => props.shapes.get(part.id))]))];
const FRAME = '.album-card';
const rowCount = (group: EntryGroup) => group.days.reduce((sum, day) => sum + day.entries.length, 0);
</script>

<template>
  <div :class="['workout-days', { selecting }]">
    <section v-for="group in groups" :key="group.key" v-memo="memo(group)" class="album-card" :data-timeline="monthKey(group.days[0]!.day)" :style="{ containIntrinsicSize: `auto ${64 + rowCount(group) * 73}px` }">
      <header class="cap" data-late>
        <h2>{{ weekSpan(group.key) }}</h2>
        <b v-if="group.key !== partial"><DurationText :minutes="group.minutes" /></b>
      </header>
      <div v-for="day in group.days" :key="day.day" :class="['one', { today: day.day === today }]">
        <time class="date" :datetime="day.day" data-late><b>{{ dateOfDay(day.day).getDate() }}</b><small>{{ weekday.format(dateOfDay(day.day)) }}</small></time>
        <div class="rows">
          <template v-for="entry in day.entries" :key="entry.id">
            <div :class="['selectable-record', 'album-row', { selected: selecting && selected.has(entry.id) }]"
              data-album-item :data-album-id="entry.id" :data-album-day="entry.day" :data-index="entry.index" @pointerdown="emit('row-down', $event, entry.index)">
              <input type="checkbox" data-late :inert="!selecting || undefined" :tabindex="selecting ? 0 : -1" :checked="selected.has(entry.id)"
                :aria-label="`${entry.title} ${formatDate(entry.start, 'auto')} ${formatTime(entry.start)}`" @change="emit('check', entry.index)" />
              <WorkoutRow :entry="entry" :shape="shapes.get(entry.id)" :to="linkOf(entry)" :open="isOpen(entry)" @click="entry.parts.length > 1 && emit('toggle', openKey(entry))" />
            </div>
            <Transition v-if="entry.parts.length > 1" :css="false" @enter="(el, done) => flowIn(el, done, FRAME)" @leave="(el, done) => flowOut(el, done, FRAME)">
              <div v-if="isOpen(entry)" class="parts">
                <div v-for="part in entry.parts" :key="part.id" class="album-row" data-album-item :data-album-id="part.id" :data-album-day="part.day">
                  <WorkoutRow :entry="part" :shape="shapes.get(part.id)" :to="linkOf(part)" part />
                </div>
              </div>
            </Transition>
          </template>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped src="./workoutAlbum.css"></style>
<style scoped>
.workout-days { display: grid; gap: 18px; }
.album-card { padding: 18px 24px 8px; }
.cap { padding-bottom: 10px; }
.one { display: grid; grid-template-columns: 62px minmax(0, 1fr); }
.one + .one { border-top: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); }
.date { padding-top: 15px; line-height: 1.1; }
.date b { display: block; color: var(--ink); font-family: var(--font-num); font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; }
.date small { color: var(--subtle); font-size: var(--fs-xs); }
.today .date b, .today .date small { color: var(--accent); }
.rows { min-width: 0; }
.parts { padding-bottom: 8px; }

/* ---------- 选择 ---------- */
.selectable-record { position: relative; display: flex; align-items: center; border-radius: 16px; transition: background 200ms ease, border-radius 220ms var(--ease-out); }
.selectable-record > :last-child { flex: 1; min-width: 0; }
/* 勾选框一直在、平时收成 0 宽；进入选择时每一行怎么走见列表页的 toggleSelecting。
   勾上时打勾的笔画「长」出来；选中的那行整行染一层品牌色。 */
.selectable-record input {
  appearance: none; display: grid; place-content: center; box-sizing: border-box; width: 0; height: 24px; margin: 0; flex-shrink: 0;
  border: 0 solid var(--line-control); border-radius: 50%; background: transparent; opacity: 0; scale: .4; pointer-events: none;
  transition: scale 300ms cubic-bezier(.2, 1.5, .4, 1), background 160ms ease, border-color 160ms ease;
}
.selecting .selectable-record input { width: 24px; margin: 0 6px 0 4px; border-width: 2px; opacity: 1; scale: 1; }
.selectable-record input::before { content: ''; width: 6px; height: 11px; margin-top: -3px; border: solid var(--accent-ink); border-width: 0 2.5px 2.5px 0;
  transform: rotate(45deg) scale(0); transition: transform 240ms cubic-bezier(.2, 1.6, .4, 1); }
.selectable-record input:checked { border-color: var(--accent); background: var(--accent); }
.selectable-record input:checked::before { transform: rotate(45deg) scale(1); }
.selectable-record input:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.selecting { user-select: none; -webkit-user-select: none; }
.selecting .selectable-record { cursor: pointer; }
.selecting .selectable-record:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.selecting .selectable-record.selected { background: color-mix(in srgb, var(--accent) 12%, transparent); }
/* 刚选上的那一行描一圈品牌色的光，随即褪掉（连成一块后中间不留边线）。 */
.selecting .selectable-record.selected::after { position: absolute; inset: 0; content: ''; border-radius: inherit; animation: sel-glow 480ms ease-out forwards; pointer-events: none; }
.selecting .selectable-record.selected + .selectable-record.selected { border-top-left-radius: 0; border-top-right-radius: 0; }
.selecting .selectable-record.selected:has(+ .selectable-record.selected) { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
@keyframes sel-glow { from { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent) 70%, transparent); } to { box-shadow: inset 0 0 0 2px transparent; } }

@media (max-width: 680px) {
  .workout-days { gap: 14px; }
  .album-card { padding: 16px 14px 6px; }
  .one { grid-template-columns: 46px minmax(0, 1fr); }
  .date b { font-size: var(--fs-3xl); }
}
@media (prefers-reduced-motion: reduce) {
  .selectable-record, .selectable-record input, .selectable-record input::before { transition: none; }
  .selecting .selectable-record.selected::after { animation: none; }
}
</style>

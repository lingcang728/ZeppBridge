<script setup lang="ts">
/* 日记首页：挑一天，看这天记了什么、再记一样。每张卡是一类：记过写数，没记是一个加号。
 * 日期下面的彩点就是那天记过的类别。最后一格是经期；没开就放「看关联」。
 * 选中的日子和下面那块托盘连成一张标签页；换一天时托盘不动，六张卡和心情那行整块收进原来那天的日期里，
 * 再从新的那天放出来，落位时数字滚过去。
 * 日期往下拉（滚轮往上、点一下选中的那天、方向键 ↓ 也行）展开四周，往上推收回。 */
import { computed, nextTick, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import { vFitWords } from '../../lib/fitWords';
import Icon from '../Icon.vue';
import RollDigits from '../RollDigits.vue';
import DayMood from './daily/DayMood.vue';
import { useDailyText } from './daily/daily.i18n';
import { PANEL_TITLE_ID } from './panelTitle';
import { DAY_CATEGORIES, useDayCategories, type DayCategory } from '../../composables/useDayCategories';
import { useDailyLog } from '../../composables/useDailyLog';
import { useDayJournal, type RecordPanel } from '../../composables/useDayJournal';
import { useSleepJournal } from '../../composables/useSleepJournal';
import { addDays, dayKey } from '../../lib/aiTask/bridgeScale';
import { backend } from '../../lib/bridge';
import { parseDisplayDate, displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDuration, formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import type { CycleLog, StateModeKind } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ open: [RecordPanel]; 'update:date': [string]; back: []; saved: [] }>();
const t = useDailyText();
const journal = useDayJournal();
const { log, error, load, write } = useDailyLog();
const { days, load: loadDays } = useDayCategories();
const bedtime = useSleepJournal();

/** 一行七天，每行的最后一天都是今天的星期几。平时只露选中的那一行；拉开看四周，同一列同一个星期。 */
const today = dayKey();
const DAYS = 28;
const ROW = 62;
const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, i + 1 - DAYS));
const lastWeek = dates.slice(-7);
const open = ref(false);
/** 正按着往下拉时露出多高；松手归位。 */
const pulled = ref<number | null>(null);
const place = computed(() => Math.max(0, dates.indexOf(props.date)));
const row = computed(() => Math.floor(place.value / 7));
const column = computed(() => place.value % 7);
const height = computed(() => pulled.value ?? (open.value ? ROW * 4 : ROW));
const lift = computed(() => -row.value * ROW * (1 - (height.value - ROW) / (ROW * 3)));

let pull: { id: number; y: number; from: number; moved: boolean } | null = null;
let swallow = false;
const pullStart = (event: PointerEvent) => { if (event.button === 0) { swallow = false; pull = { id: event.pointerId, y: event.clientY, from: height.value, moved: false }; } };
const pullMove = (event: PointerEvent) => {
  if (!pull || pull.id !== event.pointerId) return;
  const by = event.clientY - pull.y;
  if (!pull.moved) {
    if (Math.abs(by) < 6) return;
    pull.moved = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  pulled.value = Math.min(ROW * 4, Math.max(ROW, pull.from + by));
};
const pullEnd = (event: PointerEvent) => {
  if (!pull || pull.id !== event.pointerId) return;
  if (pull.moved && pulled.value !== null) { swallow = true; open.value = pulled.value > pull.from ? pulled.value > ROW * 1.5 : pulled.value > ROW * 3.5; }
  pull = null;
  pulled.value = null;
};
const choose = (day: string) => {
  if (swallow) { swallow = false; return; }
  if (day === props.date) { open.value = !open.value; return; }
  open.value = false;
  emit('update:date', day);
};
/** 滚一下只算一次：触摸板的惯性不会刚展开又收回。 */
let rolled = 0;
const roll = (event: WheelEvent) => {
  if (Math.abs(event.deltaY) < 4 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  const next = event.deltaY < 0;
  if (event.timeStamp - rolled < 500) { event.preventDefault(); rolled = event.timeStamp; return; }
  if (next === open.value) return;
  event.preventDefault();
  rolled = event.timeStamp;
  open.value = next;
};
const arrow = (event: KeyboardEvent) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  open.value = event.key === 'ArrowDown';
};
const reload = () => {
  const from = dates[0]!;
  void load(from, today);
  void loadDays(from, today);
  void bedtime.loadRange(from, today);
};
watch(journal.revision, reload, { immediate: true });

const TONES: Record<DayCategory, string> = {
  caffeine: metricColor('intake_fat_g'), food: metricColor('intake_calories'), strength: metricColor('hrv_rmssd'),
  water: metricColor('spo2'), bedtime: metricColor('sleep_score'), mood: metricColor('readiness'),
};
/** 那天到今天都在这个状态里：日期底下连一条细线。 */
const inState = (day: string) => Boolean(log.value?.state && day >= log.value.state.start_date && day <= today);
const weekday = computed(() => displayDateTimeFormatter({ weekday: 'short' }));

/** 六张卡的数、心情那行各自正画着哪一天：收进去之前还是旧的那天。 */
const shown = ref(props.date);
const moodDay = ref(props.date);
const valueOn = (list: { date: string; value: number }[] | undefined, date: string) => list?.find((each) => each.date === date)?.value;
const cards = computed(() => {
  const on = shown.value;
  const drinksOn = (date: string) => (log.value?.drinks ?? []).filter((drink) => drink.date === date);
  const caffeine = drinksOn(on).reduce((sum, drink) => sum + drink.caffeine_mg, 0);
  const kcal = valueOn(log.value?.intake_kcal, on);
  const lifted = valueOn(log.value?.strength_minutes, on);
  const water = drinksOn(on).reduce((sum, drink) => sum + (drink.volume_ml ?? 0), 0);
  const tags = bedtime.entry(on)?.behaviors.length ?? 0;
  return [
    { key: 'caffeine', name: t.value.caffeine, art: 'drink-latte', value: caffeine ? formatNumber(Math.round(caffeine)) : '', unit: 'mg' },
    { key: 'food', name: t.value.food, art: 'food-salad', value: kcal ? formatNumber(Math.round(kcal)) : '', unit: 'kcal' },
    { key: 'strength', name: t.value.strength, art: 'gear-dumbbell', value: lifted ? formatDuration(lifted) : '', unit: '' },
    { key: 'water', name: t.value.water, art: 'water-drop', value: water ? formatNumber(water / 1000, { maximumFractionDigits: 2 }) : '', unit: 'L' },
    { key: 'bedtime', name: t.value.bedtime, art: 'night-moon', value: tags ? t.value.tagCount(tags) : '', unit: '' },
  ] as const;
});

/* 经期那一格：今天是第几天。只在开着时读。 */
const cycle = shallowRef<CycleLog | null>(null);
watch([() => log.value?.show_cycle, journal.revision], ([shown]) => {
  if (shown) backend.cycleLog().then((next) => { cycle.value = next; }, () => undefined);
}, { immediate: true });

/* 换一天：字先在原地淡掉，六张空卡和心情那行整块缩进原来那天的日期里，再从新的那天放出来，快到位时字才淡进来、
 * 数字滚过去。整块按同一个比例缩，卡和卡不会互相压着。半路又换一天：还在收的收完直接从最新那天出来，
 * 已经出来的从此刻的位置掉头收回去。 */
const datesEl = ref<HTMLElement | null>(null);
const dayEl = ref<HTMLElement | null>(null);
/** 字都藏着，只剩卡和图。 */
const bare = ref(false);
let trip: { going: boolean; moves: Animation[] } | null = null;
const drop = () => { const moves = trip?.moves ?? []; trip = null; for (const move of moves) move.cancel(); };
/** 不放了，直接是新的那天。 */
const settle = () => { drop(); bare.value = false; shown.value = moodDay.value = props.date; };
/** 缩进那天的日期里时的样子。 */
const doorOf = (el: HTMLElement, date: string) => {
  const strip = datesEl.value!.getBoundingClientRect();
  const at = el.getBoundingClientRect();
  const x = strip.left + (((Math.max(0, dates.indexOf(date)) % 7) + 0.5) / 7) * strip.width - at.left - at.width / 2;
  const y = strip.top + ROW / 2 - at.top - at.height / 2;
  return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(.1)`;
};
const letOut = async () => {
  moodDay.value = props.date;
  await nextTick();
  const el = dayEl.value;
  drop();
  if (!el?.isConnected) { settle(); return; }
  const move = el.animate([{ transform: doorOf(el, props.date), opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], { duration: paced(460), easing: 'cubic-bezier(.3, .7, .2, 1)', fill: 'backwards' });
  const words = el.animate(null, { duration: paced(230) });
  const mine = trip = { going: false, moves: [move, words] };
  words.finished.then(() => { if (trip === mine) { shown.value = props.date; bare.value = false; } }, () => undefined);
  move.finished.then(() => { if (trip === mine) trip = null; }, () => undefined);
};
watch(() => props.date, (_, before) => {
  const el = dayEl.value;
  if (lessMotion() || !el?.isConnected || !datesEl.value) { settle(); return; }
  if (trip?.going) return;
  const { transform, opacity } = getComputedStyle(el);
  drop();
  const door = doorOf(el, before);
  bare.value = true;
  const move = el.animate([{ transform, opacity }, { opacity, offset: 0.7 }, { transform: door, opacity: 0 }], { duration: paced(260), delay: paced(50), easing: 'cubic-bezier(.5, 0, .8, .6)', fill: 'both' });
  trip = { going: true, moves: [move] };
  move.finished.then(letOut, () => undefined);
}, { flush: 'post' });
onDeactivated(settle);
onBeforeUnmount(drop);
const go = (panel: RecordPanel) => { settle(); emit('open', panel); };

const mood = ref<number | null>(null);
const note = ref('');
const saved = computed(() => log.value?.notes.find((each) => each.date === moodDay.value));
/* 换一天就换成那天的；同一天里重读不盖掉正在写的那句。 */
watch([() => moodDay.value, log], ([date], [before, previous]) => {
  if (date === before && previous) return;
  mood.value = saved.value?.mood ?? null;
  note.value = saved.value?.note ?? '';
}, { immediate: true });
/* 心情松手就存，带着库里那句话；正在写的那句等它自己的「保存」。 */
const saveMood = async (next: number | null) => {
  mood.value = next;
  if (await write(() => backend.dayNoteSave(moodDay.value, next, saved.value?.note ?? null))) emit('saved');
};
const dirty = computed(() => note.value.trim() !== (saved.value?.note ?? ''));
const saveNote = async () => {
  if (await write(() => backend.dayNoteSave(moodDay.value, mood.value, note.value.trim() || null))) emit('saved');
};

/* 生病、休养：再点一下就是好了。选着的时候写明白别处跟着变了什么；两句说明都占着位，开关时弹窗不变高。 */
const state = computed(() => log.value?.state?.mode ?? null);
const STATES: readonly StateModeKind[] = ['sick', 'rest'];
const since = computed(() => displayDateTimeFormatter({ month: 'short', day: 'numeric' }).format(parseDisplayDate(log.value?.state?.start_date ?? today)));
const setState = async (value: StateModeKind) => {
  if (await write(() => backend.stateModeSet(state.value === value ? null : value))) { emit('saved'); reload(); }
};
</script>

<template>
  <div class="journal-home">
    <header>
      <h2 :id="PANEL_TITLE_ID">{{ t.home }}</h2>
    </header>

    <div class="strip" role="group" :aria-label="t.month" @pointerdown="pullStart" @pointermove="pullMove" @pointerup="pullEnd" @pointercancel="pullEnd" @wheel="roll" @keydown="arrow">
    <div class="names" aria-hidden="true"><span v-for="day in lastWeek" :key="day">{{ weekday.format(parseDisplayDate(day)) }}</span></div>
    <div ref="datesEl" :class="['dates', { open, pulling: pulled !== null }]" :style="{ height: `${height}px` }">
      <div class="weeks" :style="{ transform: `translateY(${lift}px)` }">
        <i class="tab" aria-hidden="true" :style="{ transform: `translate(${column * 100}%, ${row * ROW}px)` }" />
        <button v-for="(day, index) in dates" :key="day" type="button" :class="{ now: day === today, away: !open && pulled === null && Math.floor(index / 7) !== row }" :aria-pressed="day === date"
          :tabindex="open || Math.floor(index / 7) === row ? 0 : -1"
          :aria-label="displayDateTimeFormatter({ month: 'long', day: 'numeric', weekday: 'long' }).format(parseDisplayDate(day))" @click="choose(day)">
          <em v-if="inState(day)" :class="[state, { first: !inState(addDays(day, -1)) || index % 7 === 0, end: day === today || index % 7 === 6 }]" />
          <strong>{{ Number(day.slice(8)) }}</strong>
          <span class="dots"><b v-for="category in DAY_CATEGORIES.filter((each) => days?.get(day)?.has(each))" :key="category" :style="{ background: TONES[category] }" /></span>
        </button>
      </div>
    </div>
    </div>

    <div class="sheet">
      <div ref="dayEl" :class="['day', { bare }]">
      <div class="cards">
        <button v-for="card in cards" :key="card.key" type="button" :data-panel="card.key" :class="['kind', { done: card.value }]"
          :aria-label="t.cardAria(card.name, card.value ? `${card.value} ${card.unit}`.trim() : '')" @click="go(card.key)">
          <strong v-fit-words>{{ card.name }}</strong>
          <span v-if="card.value" class="value"><RollDigits :value="card.value" /><small v-if="card.unit">{{ card.unit }}</small></span>
          <span v-else class="add"><Icon name="plus" :size="18" /></span>
          <ObjectArt :name="card.art" :size="72" flat />
        </button>
        <button v-if="log?.show_cycle" type="button" data-panel="cycle" :class="['kind', { done: cycle?.cycle_day }]" :aria-label="t.cycle" @click="go('cycle')">
          <strong v-fit-words>{{ t.cycle }}</strong>
          <span v-if="cycle?.cycle_day" class="value"><RollDigits :value="t.cycleDayNo(cycle.cycle_day)" /></span>
          <span v-else class="add"><Icon name="plus" :size="18" /></span>
          <ObjectArt name="log-cycle" :size="72" flat />
        </button>
        <button v-else type="button" data-panel="links" class="kind" :aria-label="t.links" @click="go('links')">
          <strong v-fit-words>{{ t.links }}</strong>
          <span class="add"><Icon name="chevron-right" :size="18" /></span>
          <ObjectArt name="log-links" :size="72" flat />
        </button>
      </div>
      <DayMood :key="moodDay" :model-value="mood" :names="t.moods" :label="t.howWasIt" @update:model-value="saveMood">
        <form :class="{ dirty }" @submit.prevent="saveNote">
          <input v-model="note" type="text" maxlength="300" :placeholder="t.notePlaceholder" :aria-label="t.notePlaceholder">
          <button type="submit" class="button primary" :disabled="!dirty">{{ t.save }}</button>
        </form>
      </DayMood>
      </div>
      <p v-if="error" class="bad" role="alert">{{ error }}</p>
    </div>

    <footer>
      <div class="row">
        <button v-for="one in STATES" :key="one" type="button" :class="['state', one, { on: state === one }]" :aria-pressed="state === one" @click="setState(one)"><i />{{ t[one] }}</button>
        <p :class="['effect', { on: state }]" role="status"><span v-for="one in STATES" :key="one" :class="{ on: state === one }" :aria-hidden="state !== one">{{ t.stateSince(since) }}<br>{{ one === 'sick' ? t.sickEffect : t.restEffect }}</span></p>
        <button v-if="log?.show_cycle" type="button" data-panel="links" class="pill-button quiet links" @click="go('links')">{{ t.links }}<Icon name="chevron-right" :size="14" /></button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.journal-home { --tray: color-mix(in srgb, var(--ink) 6%, transparent); min-width: 0; user-select: none; }
header { margin-bottom: 14px; color: var(--ink); }
h2 { margin: 0; font-size: 25px; font-weight: 700; line-height: 1.25; }
.strip { touch-action: none; }
.names, .weeks { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.names span { padding-bottom: 4px; overflow: hidden; color: var(--muted); font-size: var(--fs-xs); text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.dates { position: relative; overflow: hidden; transition: height 560ms cubic-bezier(.3, .9, .25, 1); }
.weeks { position: relative; grid-auto-rows: 62px; transition: transform 560ms cubic-bezier(.3, .9, .25, 1); }
.pulling, .pulling .weeks { transition: none; }
.tab { position: absolute; top: 4px; left: 0; width: calc(100% / 7); height: 58px; padding: 0 3px; transition: transform 520ms cubic-bezier(.3, .9, .25, 1); }
.tab::before { display: block; height: 100%; border-radius: 18px 18px 0 0; background: var(--tray); transition: border-radius 420ms ease; content: ''; }
.open .tab::before, .pulling .tab::before { border-radius: 18px; }
.weeks button { position: relative; display: grid; align-content: center; justify-items: center; gap: 5px; min-width: 0; margin: 0 3px; border: 0; border-radius: 18px; background: none; color: var(--ink); font: inherit; cursor: pointer; transition: opacity 300ms ease; }
.weeks .away { opacity: 0; }
.weeks strong { position: relative; font-size: var(--fs-xl); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.25; transition: scale var(--dur-base) var(--ease-out); }
.weeks button:hover strong { scale: 1.12; }
.weeks .now strong { color: var(--accent); }
.dots { position: relative; display: flex; justify-content: center; gap: 3px; height: 6px; }
.dots b { width: 6px; height: 6px; border-radius: 50%; }
.weeks em { position: absolute; right: -3px; bottom: 3px; left: -3px; height: 3px; background: var(--state); animation: state-in 420ms ease; }
.weeks em.first { left: 22%; border-radius: 2px 0 0 2px; }
.weeks em.end { right: 22%; border-radius: 0 2px 2px 0; }
.weeks em.first.end { border-radius: 2px; }
.sick { --state: #d98a5b; }
.rest { --state: #6f9fd8; }
@keyframes state-in { from { opacity: 0; transform: scaleX(.6); } }
.weeks button:focus-visible, .kind:focus-visible, .state:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }

.sheet { display: grid; gap: 14px; padding: 14px; border-radius: 24px; background: var(--tray); }
.day { display: grid; gap: 14px; }
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.kind { position: relative; display: flex; flex-direction: column; align-items: flex-start; justify-content: space-between; min-width: 0; min-height: 116px; padding: 14px 16px; border: 0; border-radius: 20px; background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: inherit; text-align: start; cursor: pointer; }
.kind::after { position: absolute; inset: 0; border-radius: inherit; background: var(--ink); opacity: 0; transition: opacity var(--dur-base) ease; content: ''; pointer-events: none; }
.kind:hover::after { opacity: .04; }
.kind strong { max-width: calc(100% - 66px); font-size: var(--fs-md); font-weight: 650; line-height: 1.25; }
.kind :deep(.object-art) { position: absolute; top: 8px; right: 8px; transition: scale var(--dur-base) var(--ease-out), opacity var(--dur-base) ease; }
.kind:not(.done) :deep(.object-art) { opacity: .45; }
:root[data-theme='dark'] .kind:not(.done) :deep(.object-art) { opacity: .7; }
.kind:hover :deep(.object-art) { opacity: 1; scale: 1.06; }
.add { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 50%; background: color-mix(in srgb, var(--ink) 8%, transparent); }
.value { position: relative; z-index: 1; max-width: 100%; font-size: 25px; font-weight: 700; line-height: 32px; white-space: nowrap; }
.value small { margin-left: 4px; font-size: .56em; font-weight: 600; }

.kind strong, .value, .add { transition: opacity 220ms ease; }
.bare .kind strong, .bare .value, .bare .add { opacity: 0; transition-duration: 90ms; }
input, input::placeholder { transition: color 220ms ease; }
.bare input, .bare input::placeholder { color: transparent; transition-duration: 90ms; }

form { position: relative; }
input { width: 100%; min-height: 50px; padding: 0 18px; border: 0; border-radius: 25px; outline: none; background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: inherit; user-select: text; }
input:focus { box-shadow: var(--mat-raised-rim), inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 22%, transparent); }
input::placeholder { color: var(--subtle); }
.dirty input { padding-inline-end: 110px; }
form .button { position: absolute; top: 7px; right: 7px; min-width: 76px; min-height: 36px; border-radius: 18px; opacity: 0; transition: opacity 200ms ease; pointer-events: none; }
.dirty .button { opacity: 1; pointer-events: auto; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
footer { margin-top: 16px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.links { margin-left: auto; }
.state { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 15px 0 12px; border: 0; border-radius: 18px; background: none; color: var(--muted); font: 600 var(--fs-sm) var(--font-sans); cursor: pointer; transition: background 260ms ease, color 260ms ease; }
.state i { width: 10px; height: 10px; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--state); transition: box-shadow 320ms ease, scale 420ms var(--ease-out); }
.state:hover { background: var(--tray); color: var(--ink); }
.state.on { background: color-mix(in srgb, var(--state) 24%, transparent); color: var(--ink); }
.state.on i { box-shadow: inset 0 0 0 5px var(--state); scale: 1.2; }
.effect { display: grid; flex: 1 1 0; min-width: 0; margin: 0; padding: 0 8px; color: var(--muted); font-size: var(--fs-xs); line-height: 1.45; }
.effect span { grid-area: 1 / 1; align-self: center; opacity: 0; transition: opacity 160ms ease; }
.effect span.on { opacity: 1; transition: opacity 360ms ease 160ms; }
@media (max-width: 620px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .effect { flex-basis: 100%; order: 1; padding: 0 12px; }
  .effect:not(.on) { display: none; }
  .kind { padding: 13px; }
  .kind strong { max-width: calc(100% - 48px); }
  .kind :deep(.object-art) { width: 56px; height: 56px; }
  .value { font-size: 22px; }
}
@media (prefers-reduced-motion: reduce) { .dates, .weeks, .tab, .tab::before, .weeks button, .weeks strong, .kind::after, .kind :deep(.object-art), .state, .state i { transition: none; } .weeks em { animation: none; } }
</style>

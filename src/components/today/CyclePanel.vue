<script setup lang="ts">
/* 经期：一张月历。点开始的那天就铺出五天，带子两头都能拖长拖短；点第一天收走，点中间就到那天为止。
 * 每一下直接存；「重置」回到刚打开这一页的样子。记够几次以后，下一次大概的日子画成斜纹。只存本机，不进给 AI 的内容。 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import Icon from '../Icon.vue';
import RollDigits from '../RollDigits.vue';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { intlLocale } from '../../i18n';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend, toUserMessage } from '../../lib/bridge';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatDate } from '../../lib/format';
import { lessMotion } from '../../lib/motion/lessMotion';
import { createSpring, type Spring } from '../../lib/motion/spring';
import { paced } from '../../lib/motion/timing';
import type { CycleLog } from '../../types/dailyLog';

defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const log = shallowRef<CycleLog | null>(null);
const error = ref('');

/* ---------- 日子：都换成从 1970 年数起的第几天，加减不用管时区 ---------- */
const DAY = 86_400_000;
const numberOf = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const keyOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const today = numberOf(dayKey());
const month = ref(dayKey().slice(0, 7));
const first = computed(() => numberOf(`${month.value}-01`));
const count = computed(() => { const [year, index] = month.value.split('-').map(Number); return new Date(year!, index!, 0).getDate(); });
/** 一周从哪天开始跟着地区走；取不到就从周一开始。 */
const firstWeekday = computed(() => {
  const locale = new Intl.Locale(intlLocale()) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
});
const lead = computed(() => (new Date(first.value * DAY).getUTCDay() - (firstWeekday.value % 7) + 7) % 7);
const rows = computed(() => Math.ceil((lead.value + count.value) / 7));
/* 2024-01-01 是周一。 */
const names = computed(() => { const format = displayDateTimeFormatter({ weekday: 'narrow' }); return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, firstWeekday.value + i))); });
const title = computed(() => displayDateTimeFormatter({ year: 'numeric', month: 'long' }).format(parseDisplayDate(`${month.value}-01`)));
const short = (n: number) => displayDateTimeFormatter({ month: 'short', day: 'numeric' }).format(parseDisplayDate(keyOf(n)));

/* ---------- 带子：一段只有头和尾，两头各一根弹簧 ---------- */
interface Run { uid: number; a: number; b: number; head: Spring; tail: Spring; ink: Spring; gone: boolean }
type Range = readonly [number, number];
const frame = ref(0);
let queued = 0;
const redraw = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; frame.value += 1; }); };
let nextUid = 1;
const runs = shallowRef<Run[]>([]);
const live = computed(() => runs.value.filter((run) => !run.gone));
const make = (a: number, b: number): Run => {
  const run: Run = { uid: nextUid++, a, b, gone: false, head: createSpring(a, redraw, 230, 25), tail: createSpring(a, redraw, 230, 25), ink: createSpring(0, redraw, 900, 58, () => { if (run.gone) runs.value = runs.value.filter((each) => each !== run); }) };
  return run;
};
const flow = (run: Run, k = 230, c = 25) => { run.head.feel(k, c); run.tail.feel(k, c); run.head.go(run.a); run.tail.go(run.b); };
const put = (a: number, b: number) => {
  const run = make(a, b);
  runs.value = [...runs.value, run].sort((x, y) => x.a - y.a);
  run.ink.go(1);
  flow(run);
  return run;
};
const drop = (run: Run) => { run.gone = true; run.b = run.a; flow(run); run.ink.feel(120, 21); run.ink.go(0); runs.value = [...runs.value]; };
const next = shallowRef<Run | null>(null);
const foretell = () => {
  const range = log.value?.next;
  if (!range) { next.value?.ink.go(0); return; }
  const [a, b] = [numberOf(range.from), numberOf(range.to)];
  next.value ??= make(a, b);
  Object.assign(next.value, { a, b });
  next.value.ink.go(1);
  flow(next.value);
};

const rangesOf = (days: readonly string[]): Range[] => {
  const out: [number, number][] = [];
  for (const n of days.map(numberOf).sort((x, y) => x - y)) { const last = out[out.length - 1]; if (last && n - last[1] <= 1) last[1] = n; else out.push([n, n]); }
  return out;
};
/** 让带子变成这几段：对得上的流过去，多的收走，少的长出来。 */
const become = (ranges: readonly Range[], still = false) => {
  const left = [...live.value];
  for (const [a, b] of ranges) {
    const at = left.findIndex((run) => run.a <= b + 6 && run.b >= a - 6);
    const run = at >= 0 ? left.splice(at, 1)[0]! : put(a, b);
    Object.assign(run, { a, b });
    if (still) { run.head.set(a); run.tail.set(b); run.ink.set(1); } else flow(run);
  }
  left.forEach(drop);
  runs.value = [...runs.value].sort((x, y) => x.a - y.a);
};
/** 挨到一起的两段并成一段。 */
const tidy = () => {
  const list = live.value;
  for (let i = 1; i < list.length; i += 1) {
    const [one, two] = [list[i - 1]!, list[i]!];
    if (two.a - one.b > 1) continue;
    two.a = one.a;
    flow(two);
    drop(one);
  }
};

/* ---------- 存 ---------- */
let opened: Range[] | null = null;
const load = async () => { log.value = await backend.cycleLog(); foretell(); };
void load().then(() => { opened = rangesOf(log.value!.days); become(opened, true); }, (cause) => { error.value = toUserMessage(cause, ''); });
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
const daysNow = () => live.value.flatMap((run) => Array.from({ length: run.b - run.a + 1 }, (_, i) => keyOf(run.a + i)));
const save = () => {
  waiting += 1;
  line = line.then(async () => {
    waiting -= 1;
    // 后面还有一下在排队：只写最后停下的样子。
    if (waiting || !log.value) return;
    const [want, have] = [new Set(daysNow()), new Set(log.value.days)];
    try {
      for (const day of want) if (!have.has(day)) await backend.cycleDaySet(day, true);
      for (const day of have) if (!want.has(day)) await backend.cycleDaySet(day, false);
      error.value = '';
      await load();
      emit('saved');
    } catch (cause) {
      error.value = toUserMessage(cause, '');
      // 没写完：画面回到库里真有的样子。
      try { await load(); become(rangesOf(log.value.days)); } catch { /* 上面已经说了出错 */ }
    }
  });
};
const same = computed(() => { const list = live.value; return Boolean((log.value, opened) && opened!.length === list.length && list.every((run, i) => run.a === opened![i]![0] && run.b === opened![i]![1])); });
const reset = () => { if (opened) { become(opened); save(); } };

/* ---------- 手 ---------- */
const grid = ref<HTMLElement | null>(null);
const dragging = shallowRef<Run | null>(null);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const at = (event: PointerEvent) => {
  const box = grid.value!.getBoundingClientRect();
  const row = clamp(Math.floor(((event.clientY - box.top) / box.height) * rows.value), 0, rows.value - 1);
  const cell = row * 7 + clamp(((event.clientX - box.left) / box.width) * 7, 0, 6.99);
  return { day: first.value - lead.value + Math.floor(cell), fine: first.value - lead.value + cell - 0.5 };
};
const bounds = (run: Run): Range => {
  const list = live.value;
  const i = list.indexOf(run);
  return [i > 0 ? list[i - 1]!.b + 2 : -Infinity, Math.min(today, i < list.length - 1 ? list[i + 1]!.a - 2 : today)];
};
const valid = (day: number) => day >= first.value && day < first.value + count.value && day <= today;
const tap = (day: number) => {
  const run = live.value.find((each) => day >= each.a && day <= each.b);
  if (run) {
    if (day === run.a) drop(run); else { run.b = day === run.b ? day - 1 : day; flow(run); }
  } else {
    const near = live.value.find((each) => (day > each.b && day - each.b <= 6) || (day < each.a && each.a - day <= 6));
    if (near) { if (day > near.b) near.b = day; else near.a = day; flow(near); } else { const after = live.value.find((each) => each.a > day); put(day, Math.min(day + 4, today, after ? after.a - 2 : today)); }
  }
  tidy();
  runs.value = [...runs.value];
  save();
};
let gesture: { id: number; x: number; y: number; day: number; run: Run | null; end: 'head' | 'tail' | 'new'; moved: boolean } | null = null;
const down = (event: PointerEvent) => {
  if (event.button !== 0 || !log.value) return;
  const { day } = at(event);
  if (!valid(day)) return;
  const run = live.value.find((each) => day >= each.a - 1 && day <= each.b + 1) ?? null;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, day, run, end: !run ? 'new' : day - run.a < run.b - day ? 'head' : 'tail', moved: false };
  grid.value!.setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  if (!g.moved) {
    if (Math.hypot(event.clientX - g.x, event.clientY - g.y) < 6) return;
    g.moved = true;
    g.run ??= put(g.day, g.day);
    dragging.value = g.run;
  }
  const run = g.run!;
  const { day, fine } = at(event);
  const [low, high] = bounds(run);
  let [head, tail] = [run.head.to, run.tail.to];
  if (g.end === 'head') { run.a = clamp(day, low, run.b); head = clamp(fine, low, run.b); }
  else if (g.end === 'tail') { run.b = clamp(day, run.a, high); tail = clamp(fine, run.a, high); }
  else { const [d, f] = [clamp(day, low, high), clamp(fine, low, high)]; run.a = Math.min(g.day, d); run.b = Math.max(g.day, d); head = Math.min(g.day, f); tail = Math.max(g.day, f); }
  run.head.feel(420, 36); run.tail.feel(420, 36);
  run.head.go(head); run.tail.go(tail);
  runs.value = [...runs.value];
};
const up = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  dragging.value = null;
  if (g.moved) { flow(g.run!); save(); } else if (event.type === 'pointerup') tap(g.day);
};
/** 键盘按下的那种点（鼠标的已经在松手时处理过了）。 */
const press = (day: number, event: MouseEvent) => { if (event.detail === 0 && valid(day)) tap(day); };

const turn = (step: number) => {
  const [year, index] = month.value.split('-').map(Number);
  month.value = dayKey(new Date(year!, index! - 1 + step, 1)).slice(0, 7);
  if (!lessMotion()) grid.value?.animate([{ opacity: 0, transform: `translateX(${step * 30}px)` }, { opacity: 1, transform: 'none' }], { duration: paced(320), easing: 'cubic-bezier(.22, 1, .36, 1)' });
};

/* ---------- 画 ---------- */
const width = ref(480);
const ROW = 48;
/** 按弹簧此刻的位置画：会流、会跨行、半路能改。换行的那头圆角收小，看得出是接着的。 */
const band = (run: Run) => {
  const start = first.value - lead.value;
  const cell = width.value / 7;
  const from = Math.max(run.head.x - start + 0.07, lead.value);
  const to = Math.min(run.tail.x - start + 0.93, lead.value + count.value);
  let out = '';
  for (let row = 0; row < rows.value; row += 1) {
    const [l, r] = [Math.max(from, row * 7), Math.min(to, row * 7 + 7)];
    if (r - l < 0.03) continue;
    const [x, w, y, h] = [(l - row * 7) * cell, (r - l) * cell, row * ROW + 4, ROW - 8];
    const a = Math.min(l === from ? h / 2 : 9, w / 2);
    const b = Math.min(r === to ? h / 2 : 9, w / 2);
    out += `M${x + a} ${y}H${x + w - b}A${b} ${b} 0 0 1 ${x + w} ${y + b}V${y + h - b}A${b} ${b} 0 0 1 ${x + w - b} ${y + h}H${x + a}A${a} ${a} 0 0 1 ${x} ${y + h - a}V${y + a}A${a} ${a} 0 0 1 ${x + a} ${y}Z`;
  }
  return { uid: run.uid, path: out, ink: clamp(run.ink.x, 0, 1) };
};
const bands = computed(() => { void frame.value; return runs.value.map(band); });
const nextBand = computed(() => { void frame.value; return next.value && band(next.value); });
const cells = computed(() => {
  void frame.value;
  const range = log.value?.next;
  return Array.from({ length: count.value }, (_, i) => {
    const day = first.value + i;
    // 带子的边扫过哪天，哪天的数字跟着鼓一下。
    let swell = 0;
    for (const run of runs.value) for (const edge of [run.head, run.tail]) swell = Math.max(swell, Math.exp(-((day - edge.x) ** 2) * 2.2) * Math.min(1, Math.abs(edge.v) / 9));
    return {
      day, column: i ? undefined : lead.value + 1, late: day > today, now: day === today,
      on: live.value.some((run) => day >= run.a && day <= run.b), likely: Boolean(range && keyOf(day) >= range.from && keyOf(day) <= range.to),
      scale: swell > 0.01 ? `scale(${(1 + swell * 0.26).toFixed(3)})` : undefined,
    };
  });
});

/* ---------- 说 ---------- */
const SAME_PERIOD_GAP = 3;
const LONGEST_CYCLE = 60;
/** 中间断一两天仍算同一次（和后端 insight/cycle.rs 同一条规则）。 */
const dayNo = computed(() => {
  const list = live.value;
  let i = list.length - 1;
  while (i > 0 && list[i]!.a - list[i - 1]!.b <= SAME_PERIOD_GAP) i -= 1;
  const day = list[i] ? today - list[i]!.a + 1 : 0;
  return day > 0 && day <= LONGEST_CYCLE ? day : null;
});
const says = computed(() => {
  const [value, run] = [log.value, dragging.value];
  if (!value) return '';
  if (run && runs.value) return `${short(run.a)} – ${short(run.b)} · ${t.value.days(run.b - run.a + 1)}`;
  if (!live.value.length) return t.value.cycleHint;
  if (value.next) return t.value.cycleNext(short(numberOf(value.next.from)), short(numberOf(value.next.to)));
  return value.periods < value.needed_periods ? t.value.cycleNeed(value.periods, value.needed_periods) : t.value.cycleUnsure;
});

let sized: ResizeObserver | null = null;
onMounted(() => { const measure = () => { width.value = grid.value?.offsetWidth || width.value; }; measure(); sized = new ResizeObserver(measure); sized.observe(grid.value!); });
onBeforeUnmount(() => {
  sized?.disconnect(); cancelAnimationFrame(queued);
  for (const run of [...runs.value, ...(next.value ? [next.value] : [])]) { run.head.stop(); run.tail.stop(); run.ink.stop(); }
});
</script>

<template>
  <div class="cycle-panel">
    <PanelHead :title="t.cycle" :back="t.back" @back="emit('back')"><button type="button" class="pill-button quiet" :disabled="same || !log" @click="reset">{{ t.reset }}</button></PanelHead>
    <div class="says" aria-live="polite">
      <strong :class="{ none: !dayNo }"><RollDigits :value="dayNo ? t.cycleDayNo(dayNo) : '—'" /></strong>
      <span>{{ says }}</span>
    </div>
    <div class="month">
      <header>
        <button type="button" :aria-label="t.prevMonth" :title="t.prevMonth" @click="turn(-1)"><Icon name="arrow-left" :size="18" /></button>
        <strong aria-live="polite">{{ title }}</strong>
        <button type="button" :aria-label="t.nextMonth" :title="t.nextMonth" @click="turn(1)"><Icon name="arrow-right" :size="18" /></button>
      </header>
      <div class="names" aria-hidden="true"><span v-for="(name, i) in names" :key="i">{{ name }}</span></div>
      <div ref="grid" class="grid" :style="{ height: `${rows * ROW}px` }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
        <svg :viewBox="`0 0 ${width} ${rows * ROW}`" aria-hidden="true">
          <defs>
            <pattern id="cycle-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M1.5 0V7" class="hatch" /></pattern>
            <linearGradient id="cycle-tone" gradientUnits="userSpaceOnUse" x1="0" y1="0" :x2="width" y2="0"><stop class="tone-a" /><stop offset="1" class="tone-b" /></linearGradient>
          </defs>
          <path v-if="nextBand" :d="nextBand.path" :opacity="nextBand.ink" fill="url(#cycle-hatch)" />
          <path v-for="each in bands" :key="each.uid" :d="each.path" :opacity="each.ink" fill="url(#cycle-tone)" />
        </svg>
        <button v-for="cell in cells" :key="cell.day" type="button" :class="{ on: cell.on, now: cell.now }" :style="{ gridColumnStart: cell.column }" :disabled="cell.late"
          :aria-pressed="cell.on" :aria-label="`${formatDate(keyOf(cell.day), 'auto')}${cell.likely ? ` · ${t.cycleLikely}` : ''}`" @click="press(cell.day, $event)"><span :style="{ transform: cell.scale }">{{ cell.day - first + 1 }}</span></button>
      </div>
    </div>
    <p v-if="log?.usual_cycle_days || log?.usual_period_days" class="usual">
      <span v-if="log.usual_cycle_days">{{ t.cycleLength }}<b>{{ t.days(log.usual_cycle_days) }}</b></span><span v-if="log.usual_period_days">{{ t.cyclePeriod }}<b>{{ t.days(log.usual_period_days) }}</b></span>
    </p>
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <small>{{ t.cycleNote }}</small>
  </div>
</template>

<style scoped>
.cycle-panel { --tone: #8d86d6; --tone-b: #a78fd8; display: grid; gap: 16px; user-select: none; }
:root[data-theme='light'] .cycle-panel { --tone: #7f7acb; --tone-b: #9a82cf; }
.pill-button { transition: opacity 260ms ease; }
.pill-button:disabled { opacity: .35; }
.says { display: grid; gap: 3px; min-height: 76px; color: var(--muted); font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.says strong { color: var(--ink); font-size: 38px; font-weight: 700; line-height: 1.15; transition: opacity 300ms ease; }
.says .none { opacity: .35; }
.month { display: grid; gap: 6px; padding: 12px 14px 14px; border-radius: 24px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.month header { display: flex; align-items: center; justify-content: space-between; color: var(--ink); }
.month header button { display: grid; width: 38px; height: 38px; place-items: center; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
.month header button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.names, .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.names span { color: var(--subtle); font-size: var(--fs-xs); text-align: center; }
.grid { position: relative; grid-auto-rows: 48px; touch-action: none; }
.grid > svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.hatch { fill: none; stroke: var(--tone); stroke-width: 2; opacity: .6; }
.tone-a { stop-color: var(--tone); }
.tone-b { stop-color: var(--tone-b); }
.grid button { position: relative; display: grid; min-width: 0; padding: 0; place-items: center; border: 0; background: none; color: var(--ink); font: 600 var(--fs-md) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: color 260ms ease; }
/* 手放上去先透出一圈，按下去缩一点：点之前就知道会落在哪天。 */
.grid button::before { position: absolute; inset: 4px max(0px, calc(50% - 20px)); border-radius: 20px; background: var(--tone); opacity: 0; transform: scale(.7); transition: opacity 200ms ease, transform 320ms cubic-bezier(.22, 1, .36, 1); content: ''; }
.grid button:hover:not(:disabled)::before { opacity: .2; transform: none; }
.grid button:active:not(:disabled)::before { opacity: .36; transform: scale(.88); }
.grid .on::before { background: #fff; }
.grid .on { color: #fff; }
.grid button span { position: relative; }
.grid .now span::after { position: absolute; bottom: -6px; left: 50%; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: currentColor; content: ''; }
.grid button:disabled { color: var(--subtle); cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.usual { display: flex; flex-wrap: wrap; gap: 4px 24px; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.usual b { margin-inline-start: 8px; color: var(--ink); font-variant-numeric: tabular-nums; }
small { color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; white-space: pre-line; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
@media (prefers-reduced-motion: reduce) { .says strong, .grid button, .grid button::before { transition: none; } }
</style>

<script setup lang="ts">
/**
 * 这几岁是从哪来的：左边一根竖条，从实际年龄一项一项走到估算年龄；每一段伸出一条带子，连到右边自己那一行。
 *
 * 右边每行：实物、名字、横条，和因此赚回或走快了几年；这一项具体是多少、同龄人是多少，点进去看。横条共用一把尺，竖线就是同龄人，
 * 往右是更年轻，表头就是一条坐标轴：同龄人是 0，往右一格一年；长短能直接互相比；一段竖条、它的带子和横条同一刻走完。
 * 竖线靠着名字那边，左边只留走快的那几项用得到的长度，名字和横条之间不空着。
 * 行的先后按竖条上的段从上到下排，带子不交叉；没计入的排在最后，没有带子。指着哪一段或哪一行，那一路亮着，别的退后。
 * 力量没确认过时，就在那一行上问一句。窄屏放不下带子：竖条换成横着的尺子（AgeRuler）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import AgeRuler from './AgeRuler.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { FACTOR_ART, FACTORS, factorTone } from './factors';
import { assembleOrder, SEGMENT_GAP_MS, yearScale } from './assemble';
import { plainYears, shownAges } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';
import { lessMotion } from '../../lib/motion/lessMotion';
import { OPEN_EASE, paced } from '../../lib/motion/timing';

const props = defineProps<{ report: BodyAgeReport; years: Map<AgeFactor, number>; /** 第一份结果还没揭晓：先不写岁数。 */ sealed: boolean; /** 数字停稳了：一段段长出来。 */ settled: boolean; busy: boolean; canDecline: boolean }>();
const emit = defineEmits<{ open: [factor: AgeFactor, origin: HTMLElement]; strength: [always: boolean] }>();
const t = useBodyAgeText();
const ages = computed(() => (props.sealed ? null : shownAges(props.report)));

/* ---------- 竖条上的段 ---------- */
/** 上面老、下面年轻：让年龄变小的从实际年龄往下排，变大的往上排。 */
const spans = computed(() => {
  if (!ages.value) return [];
  let down = 0, up = 0;
  return assembleOrder(props.years).flatMap((factor) => {
    const value = props.years.get(factor)!;
    if (!value) return [];
    const from = value < 0 ? down : up + value;
    if (value < 0) down += value; else up += value;
    return [{ factor, value, high: from, low: value < 0 ? from + value : from - value }];
  }).sort((a, b) => b.high - a.high);
});
const range = computed(() => ({ high: Math.max(0.2, ...spans.value.map((span) => span.high)), low: Math.min(-0.2, ...spans.value.map((span) => span.low)) }));

/* ---------- 右边的行 ---------- */
const order = computed(() => { const lined = spans.value.map((span) => span.factor); return [...lined, ...FACTORS.filter((factor) => !lined.includes(factor))]; });
const scale = computed(() => yearScale(props.years.values()));
/** 坐标轴上的刻度：年数少一年一格，多了两年、五年一格，不挤。 */
const ticks = computed(() => {
  const { mid, per } = scale.value, room = (100 - mid) / per;
  const step = [1, 2, 5, 10].find((each) => room / each <= 4) ?? 20;
  const at = (years: number) => ({ years: Math.abs(years), at: mid + years * per });
  return [...Array.from({ length: Math.floor(mid / per / step + 1e-6) }, (_, index) => at(-(index + 1) * step)), ...Array.from({ length: Math.floor(room / step + 1e-6) }, (_, index) => at((index + 1) * step))];
});
const rows = computed(() => order.value.flatMap((factor) => {
  const one = props.report.factors.find((item) => item.factor === factor);
  if (!one) return [];
  const years = props.sealed ? undefined : props.years.get(factor);
  return [{
    factor, tone: factorTone(factor), asks: one.status === 'unconfirmed', counted: props.years.has(factor),
    years: props.years.has(factor) ? years ?? 0 : null, known: years !== undefined, status: t.value.statusShort[one.status],
    bar: years ? { width: `${Math.abs(years) * scale.value.per}%`, older: years > 0 } : null,
    turn: Math.max(0, assembleOrder(props.years).indexOf(factor)) * SEGMENT_GAP_MS,
  }];
}));

/* ---------- 带子 ---------- */
const list = ref<HTMLElement | null>(null);
const marks = ref({ height: 480, gap: 96, mids: new Map<AgeFactor, number>() });
const els = new Map<AgeFactor, HTMLElement>();
const setRow = (factor: AgeFactor, el: unknown) => { if (el instanceof HTMLElement) els.set(factor, el); else els.delete(factor); };
const lanes = ref<SVGSVGElement | null>(null);
const peersEl = ref<HTMLElement | null>(null);
/** 「同龄人」这块名牌占坐标轴的百分之几：各语言长短差很多，被它压到的数字不写，下面的刻度线还在。 */
const plate = ref(0);
const measure = () => {
  if (!list.value) return;
  const axis = peersEl.value?.parentElement?.clientWidth;
  plate.value = axis ? peersEl.value!.offsetWidth / axis * 100 : 0;
  marks.value = { height: list.value.offsetHeight, gap: lanes.value?.clientWidth || 96, mids: new Map([...els].map(([factor, el]) => [factor, el.offsetTop + el.offsetHeight / 2])) };
};
let watcher: ResizeObserver | null = null;
onMounted(() => { measure(); watcher = new ResizeObserver(measure); watcher.observe(list.value!); watcher.observe(peersEl.value!); });
watch([order, t], () => { void nextTick(measure); });
onBeforeUnmount(() => { watcher?.disconnect(); window.clearTimeout(risen); window.clearTimeout(leaving); });
const PAD = 26;
const yOf = (years: number) => PAD + (range.value.high - years) / (range.value.high - range.value.low) * (marks.value.height - PAD * 2);
const ribbons = computed(() => spans.value.map((span) => {
  const [top, bottom] = [yOf(span.high) + 1, yOf(span.low) - 1], w = marks.value.gap, mid = marks.value.mids.get(span.factor) ?? 0, half = 11;
  return { ...span, tone: factorTone(span.factor), top, height: Math.max(3, bottom - top), wait: `${Math.max(0, assembleOrder(props.years).indexOf(span.factor)) * SEGMENT_GAP_MS}ms`,
    path: `M0 ${top}C${w * 0.5} ${top} ${w * 0.5} ${mid - half} ${w} ${mid - half}L${w} ${mid + half}C${w * 0.5} ${mid + half} ${w * 0.5} ${bottom} 0 ${bottom}Z` };
}));

/** 正一项一项亮起来：只有这时才排队，之后指来指去都是立刻跟着变。 */
const rising = ref(false);
let risen = 0;
const stop = ref<HTMLElement | null>(null);
const RISE_MS = paced(460);
watch(() => props.settled, (on) => {
  window.clearTimeout(risen);
  rising.value = on;
  if (!on) return;
  const total = Math.max(0, ribbons.value.length - 1) * SEGMENT_GAP_MS + RISE_MS;
  risen = window.setTimeout(() => { rising.value = false; }, total);
  if (lessMotion()) return;
  // 圆点从实际年龄出发，一项一项加过去，停在估算年龄。
  void nextTick(() => {
    if (!stop.value || !ages.value) return;
    let sum = 0;
    const end = yOf(ages.value.difference), steps = assembleOrder(props.years).filter((factor) => props.years.get(factor));
    stop.value.animate([{ transform: `translateY(${yOf(0) - end}px)`, easing: OPEN_EASE }, ...steps.map((factor, index) => {
      sum += props.years.get(factor)!;
      return { transform: `translateY(${yOf(sum) - end}px)`, offset: (index + 1) / steps.length, easing: OPEN_EASE };
    })], { duration: total });
  });
});

const linked = ref<AgeFactor | null>(null);
let leaving = 0;
/** 从一行挪到下一行，中间那道缝里不先全亮一下。 */
const link = (factor: AgeFactor | null) => {
  window.clearTimeout(leaving);
  if (factor) linked.value = ribbons.value.some((one) => one.factor === factor) ? factor : null;
  else leaving = window.setTimeout(() => { linked.value = null; }, 90);
};
const open = (factor: AgeFactor) => emit('open', factor, els.get(factor)!);
</script>

<template>
  <div :class="['age-flow', { 'is-on': settled, 'is-rising': rising, 'has-link': linked }]" :style="{ '--rise': `${RISE_MS}ms`, '--ease': OPEN_EASE }">
    <AgeRuler v-if="ages" class="flat" :report="report" :revealed="settled" compact />
    <div class="column" aria-hidden="true">
      <span class="groove" />
      <button v-for="one in ribbons" :key="one.factor" type="button" tabindex="-1" :class="['seg', { older: one.value > 0, 'is-linked': linked === one.factor }]" :style="{ '--tone': one.tone, '--wait': one.wait, top: `${one.top}px`, height: `${one.height}px` }"
        @pointerenter="link(one.factor)" @pointerleave="link(null)" @click="open(one.factor)"><i /></button>
      <template v-if="ages">
        <i class="from" :style="{ top: `${yOf(0)}px` }" />
        <i ref="stop" class="stop" :style="{ top: `${yOf(ages.difference)}px` }" />
      </template>
    </div>
    <!-- 画布不占高度：它的高度抄自右边那一列，自己再占位的话就把那一列撑住，窗口变窄以后缩不回来。 -->
    <div class="lanes"><svg ref="lanes" :viewBox="`0 0 ${marks.gap} ${marks.height}`" preserveAspectRatio="none" aria-hidden="true">
      <path v-for="one in ribbons" :key="one.factor" :d="one.path" :class="{ 'is-linked': linked === one.factor }" :style="{ '--tone': one.tone, '--wait': one.wait }" @pointerenter="link(one.factor)" @pointerleave="link(null)" @click="open(one.factor)" />
    </svg></div>
    <div class="table" :style="{ '--mid': `${scale.mid}%` }">
      <div class="scale" aria-hidden="true"><div class="axis">
        <b ref="peersEl" :style="{ left: `${scale.mid}%` }">{{ t.peers }}</b><span v-for="tick in ticks" v-show="Math.abs(tick.at - scale.mid) > plate / 2 + 12" :key="tick.at" :style="{ left: `${tick.at}%` }">−{{ tick.years }}</span>
      </div></div>
      <div ref="list" class="rows">
        <div v-for="row in rows" :key="row.factor" :ref="(el) => setRow(row.factor, el)" :class="['row', { asks: row.asks, 'is-linked': linked === row.factor }]" :style="{ '--tone': row.tone, '--wait': `${row.turn}ms` }"
          @pointerenter="link(row.factor)" @pointerleave="link(null)" @focusin="link(row.factor)" @focusout="link(null)">
          <button v-if="!row.asks" type="button" class="open" aria-haspopup="dialog" :aria-label="`${t.factors[row.factor]} ${row.years === null ? row.status : row.known ? `${row.years > 0 ? t.axisOlder : t.axisYounger} ${t.years(plainYears(row.years))}` : ''}`" @click="open(row.factor)" />
          <ObjectArt :name="FACTOR_ART[row.factor]" :size="54" />
          <span class="what"><strong>{{ t.factors[row.factor] }}</strong><span v-if="row.asks">{{ t.strengthAsk }}</span></span>
          <span v-if="row.asks" class="choice answers">
            <button type="button" :disabled="busy" @click="emit('strength', true)">{{ t.strengthYes }}</button>
            <button v-if="canDecline" type="button" :disabled="busy" @click="emit('strength', false)">{{ t.strengthNo }}</button>
          </span>
          <template v-else>
            <span class="meter"><i class="mid" /><i v-for="tick in ticks" :key="tick.at" class="notch" :style="{ left: `${tick.at}%` }" /><span v-if="row.bar" :class="['bar', { older: row.bar.older }]" :style="{ width: row.bar.width }"><i /></span></span>
            <b v-if="row.known && row.years !== null" class="years tabular-nums">{{ row.years < 0 ? '−' : row.years > 0 ? '+' : '' }}{{ plainYears(row.years) }}</b>
            <span v-else class="status">{{ row.years === null ? row.status : '–' }}</span>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.age-flow { container-type: inline-size; display: grid; grid-template-columns: 34px minmax(56px, 128px) minmax(0, 1fr); min-width: 0; }
.flat { display: none; }
.column, .lanes { margin-top: 44px; }
.column { position: relative; }
.groove { position: absolute; inset: 0; border-radius: 17px; background: var(--mat-inset); }
.seg { position: absolute; left: 0; width: 100%; padding: 0; border: 0; border-radius: 7px; background: none; overflow: hidden; cursor: pointer; transition: opacity 220ms ease; }
/* 颜色在自己的格子里推满，圆角不跟着压扁；竖的、横的、带子用同一个起点、时长和曲线。 */
.seg i, .bar i { position: absolute; inset: 0; border-radius: inherit; background: var(--tone); transition: transform 240ms ease; }
.seg i { transform: translateY(-101%); }
.seg.older i { transform: translateY(101%); }
.bar i { transform: translateX(-101%); }
.bar.older i { transform: translateX(101%); }
.is-on :is(.seg, .bar) i { transform: none; }
.is-rising :is(.seg, .bar) i { transition: transform var(--rise) var(--ease) var(--wait); }
.has-link :is(.seg, .row):not(.is-linked) .bar, .has-link .seg:not(.is-linked) { opacity: .3; }
.from, .stop { position: absolute; left: 50%; width: 22px; height: 22px; border: 4px solid var(--ink); border-radius: 50%; background: var(--mat-card-solid); box-shadow: 0 0 0 3px var(--mat-card-solid); translate: -50% -50%; pointer-events: none; }
.stop { border-width: 0; width: 18px; height: 18px; background: var(--ink); opacity: 0; transition: opacity 160ms ease; }
.is-on .stop { opacity: 1; }
.lanes { position: relative; }
.lanes svg { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: visible; }
.lanes path { fill: var(--tone); opacity: 0; cursor: pointer; transition: opacity 220ms ease; }
.is-on .lanes path { opacity: .2; }
.is-rising .lanes path { transition: opacity var(--rise) var(--ease) var(--wait); }
.is-on.has-link .lanes path { opacity: .07; }
.is-on.has-link .lanes path.is-linked { opacity: .62; }

.table { display: grid; grid-template-columns: var(--cols); gap: 0 18px; --cols: 74px minmax(96px, max-content) minmax(150px, 1fr) minmax(52px, max-content); min-width: 0; }
.scale { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; height: 44px; padding: 0 16px; font-size: var(--fs-xs); }
/* 坐标轴和下面每一行的横条同一栏、同一个 0。 */
.axis { position: relative; grid-column: 3; }
.axis b { position: absolute; top: 0; padding: 3px 13px; border-radius: 999px; background: var(--ink); color: var(--mat-card-solid); font-size: var(--fs-sm); font-weight: 700; line-height: 1.55; white-space: nowrap; translate: -50% 0; }
/* 从名牌往下接到第一行的那根白线，后面每一行自己接着画。 */
.axis b::after { position: absolute; top: 100%; left: 50%; width: 3px; height: 26px; margin-left: -1.5px; background: var(--ink); content: ''; }
.axis span { position: absolute; top: 3px; color: var(--ink); font-family: var(--font-num); font-size: var(--fs-lg); font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.4; translate: -50% 0; }
.rows { position: relative; display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; grid-auto-rows: minmax(74px, 1fr); row-gap: 8px; }
.row { position: relative; display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; padding: 9px 16px; border-radius: 18px; background: var(--mat-inset); color: var(--ink); transition: background var(--dur-base) ease, opacity 200ms ease; }
.row:has(.open):hover, .row.is-linked { background: color-mix(in srgb, var(--tone) 12%, var(--mat-inset)); }
.open { position: absolute; inset: 0; padding: 0; border: 0; border-radius: inherit; background: none; cursor: pointer; }
.open:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.row > :not(.open, .answers) { pointer-events: none; }
.what { display: grid; gap: 2px; min-width: 0; }
.what strong { font-size: var(--fs-lg); font-weight: 700; overflow-wrap: anywhere; }
.what span { color: var(--muted); font-size: var(--fs-sm); line-height: 1.4; overflow-wrap: anywhere; }
/* 问句和按钮一行，按钮多宽由自己的字定，不跟着上面几行分列。 */
.row.asks { grid-template-columns: 58px minmax(0, 1fr) auto; column-gap: 18px; }
.meter { position: relative; align-self: center; height: 20px; border-radius: 999px; background: linear-gradient(90deg, color-mix(in srgb, var(--ink) 7%, transparent) var(--mid), color-mix(in srgb, var(--accent) 8%, transparent) 0, color-mix(in srgb, var(--accent) 24%, transparent)); }
.notch { position: absolute; inset: 0 auto; width: 2px; margin-left: -1px; background: color-mix(in srgb, var(--ink) 16%, transparent); }
.mid { position: absolute; z-index: 1; inset: -7px auto -7px var(--mid); width: 3px; margin-left: -1.5px; border-radius: 2px; background: var(--ink); }
.bar { position: absolute; inset: 0 auto 0 var(--mid); overflow: hidden; border-radius: 0 999px 999px 0; transition: opacity 220ms ease; }
.bar.older { inset: 0 calc(100% - var(--mid)) 0 auto; border-radius: 999px 0 0 999px; }
.years { justify-self: end; font-family: var(--font-num); font-size: 24px; font-weight: 650; letter-spacing: -.01em; }
.status { justify-self: end; color: var(--muted); font-size: var(--fs-sm); }

@media (max-width: 1080px) {
  .age-flow { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .column, .lanes { display: none; }
  .flat { display: block; }
}
/* 中等宽：问力量那一行的按钮放不下就换到下一行，不把问句挤成一条；它变高时别的行不跟着变高。 */
@container (max-width: 860px) {
  .rows { grid-auto-rows: minmax(88px, auto); }
  .row.asks { display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .row.asks .what { flex: 1 1 12em; }
  .answers { margin-left: auto; }
  .answers button { white-space: nowrap; }
  /* 德语的长单词（Ruheherzfrequenz）要整个放下，横条让一点。 */
  .table:lang(de) { --cols: 74px max-content minmax(110px, 1fr) max-content; column-gap: 12px; }
}
@container (max-width: 600px) {
  .table, .table:lang(de) { --cols: 62px minmax(0, 1fr) max-content; }
  .meter, .scale { display: none; }
  .column, .lanes { margin-top: 0; }
  /* 问力量那一行在窄处是两层：各行按自己的高，不跟着它一起变高。 */
  .rows { grid-auto-rows: minmax(68px, auto); }
  .row.asks { display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 0 18px; }
  .answers { grid-column: 2; justify-content: flex-start; margin: 6px 0 0; }
  .answers:is(:lang(de), :lang(ko)) { grid-column: 1 / -1; justify-content: flex-end; }
  /* 这一档更窄：德语再小半号、少留点空，长单词不从中间断开。 */
  .answers button { padding-inline: 14px; }
  .table:lang(de) .row:not(.asks) { column-gap: 12px; }
  .what strong:lang(de) { font-size: var(--fs-sm); }
}
@media (prefers-reduced-motion: reduce) { .seg, .seg i, .stop, .bar, .bar i, .lanes path, .row { transition: none !important; } }
</style>

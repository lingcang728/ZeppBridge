<script setup lang="ts">
/**
 * 这几岁是从哪来的：左边一根竖条，从实际年龄一项一项走到估算年龄；每一段伸出一条带子，连到右边自己那一行。
 *
 * 右边每行：这一项你是多少、同龄人是多少、因此年轻或老了几岁。横条共用一把尺，中线就是同龄人，往右是更年轻，长短能直接互相比。
 * 行的先后按竖条上的段从上到下排，带子不交叉；没计入的排在最后，没有带子。指着哪一段或哪一行，那一路亮着，别的退后。
 * 力量没确认过时，就在那一行上问一句。窄屏放不下带子：竖条换成横着的尺子（AgeRuler）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import AgeRuler from './AgeRuler.vue';
import Icon from '../Icon.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { FACTOR_ART, FACTORS, factorTone } from './factors';
import { assembleOrder, SEGMENT_GAP_MS } from './assemble';
import { ageText, shownAges, signedYears, splitUnit } from './ageNumbers';
import { partValue } from './partValue';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: BodyAgeReport; years: Map<AgeFactor, number>; /** 第一份结果还没揭晓：先不写岁数。 */ sealed: boolean; /** 数字停稳了：一段段长出来。 */ settled: boolean; busy: boolean; canDecline: boolean }>();
const emit = defineEmits<{ open: [factor: AgeFactor, origin: HTMLElement]; strength: [always: boolean] }>();
const t = useBodyAgeText();
const unit = computed(() => splitUnit(t.value.years));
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
const reach = computed(() => Math.max(1, ...[...props.years.values()].map(Math.abs)));
const rows = computed(() => order.value.flatMap((factor) => {
  const one = props.report.factors.find((item) => item.factor === factor);
  if (!one) return [];
  const main = one.parts[0], years = props.sealed ? undefined : props.years.get(factor);
  return [{
    factor, tone: factorTone(factor), asks: one.status === 'unconfirmed', counted: props.years.has(factor),
    value: main && one.status !== 'no_data' ? partValue(main.part, main.value) : null,
    peers: main && one.status !== 'no_data' && main.typical !== null ? partValue(main.part, main.typical) : null,
    years: props.years.has(factor) ? (years === undefined ? '–' : signedYears(years)) : null, status: t.value.statusShort[one.status],
    bar: years ? { width: `${Math.abs(years) / reach.value * 50}%`, older: years > 0 } : null,
    wait: `${Math.max(0, assembleOrder(props.years).indexOf(factor)) * SEGMENT_GAP_MS}ms`,
  }];
}));

/* ---------- 带子 ---------- */
const list = ref<HTMLElement | null>(null);
const marks = ref({ height: 480, gap: 96, mids: new Map<AgeFactor, number>() });
const els = new Map<AgeFactor, HTMLElement>();
const setRow = (factor: AgeFactor, el: unknown) => { if (el instanceof HTMLElement) els.set(factor, el); else els.delete(factor); };
const lanes = ref<SVGSVGElement | null>(null);
const measure = () => {
  if (!list.value) return;
  marks.value = { height: list.value.offsetHeight, gap: lanes.value?.clientWidth || 96, mids: new Map([...els].map(([factor, el]) => [factor, el.offsetTop + el.offsetHeight / 2])) };
};
let watcher: ResizeObserver | null = null;
onMounted(() => { measure(); watcher = new ResizeObserver(measure); watcher.observe(list.value!); });
watch(order, () => { void nextTick(measure); });
onBeforeUnmount(() => watcher?.disconnect());
const PAD = 26;
const yOf = (years: number) => PAD + (range.value.high - years) / (range.value.high - range.value.low) * (marks.value.height - PAD * 2);
const ribbons = computed(() => spans.value.map((span) => {
  const [top, bottom] = [yOf(span.high) + 1, yOf(span.low) - 1], w = marks.value.gap, mid = marks.value.mids.get(span.factor) ?? 0, half = 11;
  return { ...span, tone: factorTone(span.factor), top, height: Math.max(3, bottom - top), wait: `${Math.max(0, assembleOrder(props.years).indexOf(span.factor)) * SEGMENT_GAP_MS}ms`,
    path: `M0 ${top}C${w * 0.5} ${top} ${w * 0.5} ${mid - half} ${w} ${mid - half}L${w} ${mid + half}C${w * 0.5} ${mid + half} ${w * 0.5} ${bottom} 0 ${bottom}Z` };
}));

const linked = ref<AgeFactor | null>(null);
const link = (factor: AgeFactor | null) => { linked.value = factor && ribbons.value.some((one) => one.factor === factor) ? factor : null; };
const open = (factor: AgeFactor) => emit('open', factor, els.get(factor)!);
</script>

<template>
  <div :class="['age-flow', { 'is-on': settled, 'has-link': linked }]">
    <AgeRuler v-if="ages" class="flat" :report="report" :revealed="settled" compact />
    <div class="column" aria-hidden="true">
      <span class="groove" />
      <button v-for="one in ribbons" :key="one.factor" type="button" tabindex="-1" :class="['seg', { 'is-linked': linked === one.factor }]" :style="{ '--tone': one.tone, '--wait': settled ? one.wait : '0ms', top: `${one.top}px`, height: `${one.height}px` }"
        @pointerenter="link(one.factor)" @pointerleave="link(null)" @click="open(one.factor)" />
      <template v-if="ages">
        <b class="end" :style="{ top: `${yOf(0)}px` }">{{ t.actualAge(ageText(ages.actual)) }}</b>
        <i class="stop" :style="{ top: `${yOf(ages.difference)}px`, '--wait': settled ? `${ribbons.length * SEGMENT_GAP_MS}ms` : '0ms' }" />
      </template>
    </div>
    <svg ref="lanes" class="lanes" :viewBox="`0 0 ${marks.gap} ${marks.height}`" :height="marks.height" aria-hidden="true">
      <path v-for="one in ribbons" :key="one.factor" :d="one.path" :class="{ 'is-linked': linked === one.factor }" :style="{ '--tone': one.tone, '--wait': settled ? one.wait : '0ms' }" @pointerenter="link(one.factor)" @pointerleave="link(null)" @click="open(one.factor)" />
    </svg>
    <div class="table">
      <p class="scale" aria-hidden="true"><span>← {{ t.axisOlder }}</span><b>{{ t.peers }}</b><span>{{ t.axisYounger }} →</span></p>
      <div ref="list" class="rows">
        <div v-for="row in rows" :key="row.factor" :ref="(el) => setRow(row.factor, el)" :class="['row', { asks: row.asks, 'is-linked': linked === row.factor }]" :style="{ '--tone': row.tone, '--wait': settled ? row.wait : '0ms' }"
          @pointerenter="link(row.factor)" @pointerleave="link(null)" @focusin="link(row.factor)" @focusout="link(null)">
          <button v-if="!row.asks" type="button" class="open" aria-haspopup="dialog" :aria-label="`${t.factors[row.factor]} ${row.years === null ? row.status : t.years(row.years)}`" @click="open(row.factor)" />
          <ObjectArt :name="FACTOR_ART[row.factor]" :size="46" />
          <span class="what"><strong>{{ t.factors[row.factor] }}</strong><span v-if="row.asks">{{ t.strengthAsk }}</span><span v-else-if="row.value" class="tabular-nums">{{ row.value }}</span></span>
          <span v-if="row.asks" class="answers">
            <button type="button" class="button button-primary" :disabled="busy" @click="emit('strength', true)">{{ t.strengthYes }}</button>
            <button v-if="canDecline" type="button" class="button button-secondary" :disabled="busy" @click="emit('strength', false)">{{ t.strengthNo }}</button>
          </span>
          <template v-else>
            <span class="meter"><i class="mid" /><i v-if="row.bar" :class="['bar', { older: row.bar.older }]" :style="{ width: row.bar.width }" /><small v-if="row.peers" class="tabular-nums">{{ row.peers }}</small></span>
            <span v-if="row.years !== null" class="years tabular-nums"><small v-if="unit[0]">{{ unit[0] }}</small><b>{{ row.years }}</b><small v-if="unit[1]">{{ unit[1] }}</small></span>
            <span v-else class="years"><small>{{ row.status }}</small></span>
            <Icon name="chevron-right" :size="16" />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.age-flow { container-type: inline-size; display: grid; grid-template-columns: 34px minmax(56px, 128px) minmax(0, 1fr); min-width: 0; }
.flat { display: none; }
.column, .lanes { margin-top: 30px; }
.column { position: relative; }
.groove { position: absolute; inset: 0; border-radius: 17px; background: var(--mat-inset); }
.seg { position: absolute; left: 0; width: 100%; padding: 0; border: 0; border-radius: 7px; background: var(--tone); cursor: pointer; opacity: 0; transform: scaleY(.2); transform-origin: 50% 0; transition: transform 300ms var(--ease-out) var(--wait), opacity 200ms ease var(--wait); }
.is-on .seg { opacity: 1; transform: none; }
.has-link .seg:not(.is-linked) { opacity: .28; transition-delay: 0ms; }
.end { position: absolute; right: calc(100% + 12px); width: max-content; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; translate: 0 -50%; }
.end::after { position: absolute; top: 50%; right: -48px; width: 42px; height: 2px; border-radius: 1px; background: var(--ink); content: ''; }
.stop { position: absolute; left: 50%; width: 22px; height: 22px; border: 4px solid var(--mat-card-solid); border-radius: 50%; background: var(--ink); translate: -50% -50%; opacity: 0; pointer-events: none; transition: opacity 260ms ease var(--wait); }
.is-on .stop { opacity: 1; }
.lanes { display: block; width: 100%; overflow: visible; }
.lanes path { fill: var(--tone); opacity: 0; cursor: pointer; transition: opacity 420ms ease calc(var(--wait) + 120ms); }
.is-on .lanes path { opacity: .2; }
.is-on.has-link .lanes path { opacity: .07; transition: opacity 180ms ease; }
.is-on.has-link .lanes path.is-linked { opacity: .62; }

.table { --cols: 46px minmax(110px, 1fr) minmax(150px, 1.7fr) minmax(82px, auto) 16px; min-width: 0; }
.scale { display: grid; grid-template-columns: var(--cols); gap: 0 16px; height: 30px; margin: 0; padding: 0 16px; align-items: center; color: var(--muted); font-size: var(--fs-xs); }
.scale > * { grid-row: 1; grid-column: 3; white-space: nowrap; }
.scale b { justify-self: center; color: var(--ink); font-weight: 650; }
.scale span:last-child { justify-self: end; }
.rows { position: relative; display: grid; grid-auto-rows: minmax(76px, 1fr); gap: 8px; }
.row { position: relative; display: grid; grid-template-columns: var(--cols); align-items: center; gap: 0 16px; padding: 9px 16px; border-radius: 18px; background: var(--mat-inset); color: var(--ink); transition: background var(--dur-base) ease, opacity 200ms ease; }
.row:has(.open):hover, .row.is-linked { background: color-mix(in srgb, var(--tone) 12%, var(--mat-inset)); }
.open { position: absolute; inset: 0; padding: 0; border: 0; border-radius: inherit; background: none; cursor: pointer; }
.open:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.row > :not(.open, .answers) { pointer-events: none; }
.row > :deep(svg:last-child) { color: var(--subtle); }
.what { display: grid; gap: 2px; min-width: 0; }
.what strong { font-size: var(--fs-md); font-weight: 700; overflow-wrap: anywhere; }
.what span { color: var(--muted); font-size: var(--fs-sm); line-height: 1.4; overflow-wrap: anywhere; }
.asks .what { grid-column: 2 / 4; }
.answers { display: flex; flex-wrap: wrap; grid-column: 4 / 6; justify-content: flex-end; gap: 8px; }
.meter { position: relative; display: grid; align-self: stretch; align-content: center; justify-items: center; }
.meter::before { position: absolute; top: 50%; right: 0; left: 0; height: 10px; margin-top: -13px; border-radius: 5px; background: color-mix(in srgb, var(--ink) 7%, transparent); content: ''; }
.mid { position: absolute; z-index: 1; top: 50%; left: 50%; width: 2px; height: 22px; margin: -19px -1px 0; border-radius: 1px; background: var(--ink); }
.bar { position: absolute; top: 50%; left: 50%; height: 10px; margin-top: -13px; border-radius: 0 5px 5px 0; background: var(--tone); transform: scaleX(0); transform-origin: 0 50%; transition: transform 420ms var(--ease-out) calc(var(--wait) + 160ms); }
.bar.older { right: 50%; left: auto; border-radius: 5px 0 0 5px; transform-origin: 100% 50%; }
.is-on .bar { transform: none; }
.meter small { margin-top: 26px; color: var(--muted); font-size: var(--fs-xs); white-space: nowrap; }
.years { display: flex; align-items: baseline; justify-content: flex-end; gap: 4px; }
.years b { font-family: var(--font-num); font-size: 28px; font-weight: 650; letter-spacing: -.01em; }
.years small { color: var(--muted); font-size: var(--fs-sm); }

@media (max-width: 1080px) {
  .age-flow { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .column, .lanes { display: none; }
  .flat { display: block; }
}
@container (max-width: 600px) {
  .table { --cols: 40px minmax(0, 1fr) auto 16px; }
  .meter, .scale { display: none; }
  .asks .what { grid-column: 2 / -1; }
  .answers { grid-column: 2 / -1; justify-content: flex-start; margin-top: 6px; }
}
@media (prefers-reduced-motion: reduce) { .seg, .stop, .bar, .lanes path, .row { transition: none; } }
</style>

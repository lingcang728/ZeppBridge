<script setup lang="ts">
/* 六项各占几岁，样子和首页「我的指标」一样：圆点加名字、大数、曲线，底行是你和同龄人的读数。点开看大图和说明。
   力量没确认过时，就在卡上问那一句。 */
import { computed } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import FactorCurve from './FactorCurve.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { FACTOR_ART, FACTORS, factorTone } from './factors';
import { assembleOrder, SEGMENT_GAP_MS } from './assemble';
import { signedYears, splitUnit } from './ageNumbers';
import { partValue } from './partValue';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: BodyAgeReport; years: Map<AgeFactor, number>; /** 第一份结果还没揭晓：先不写岁数。 */ sealed: boolean; /** 数字停稳了：岁数跟着尺子一段段亮。 */ settled: boolean; /** 正指着哪一项。 */ linked: AgeFactor | null; busy: boolean; canDecline: boolean }>();
const emit = defineEmits<{ open: [factor: AgeFactor, origin: HTMLElement]; strength: [always: boolean]; link: [factor: AgeFactor | null] }>();
const t = useBodyAgeText();
const unit = computed(() => splitUnit(t.value.years));
const order = computed(() => assembleOrder(props.years));
const tiles = computed(() => FACTORS.flatMap((factor) => {
  const one = props.report.factors.find((item) => item.factor === factor);
  if (!one) return [];
  const years = props.years.get(factor);
  const main = one.parts[0];
  const value = main && one.status !== 'no_data' ? partValue(main.part, main.value) : null;
  return [{
    factor, one, tone: factorTone(factor), asks: one.status === 'unconfirmed', counted: years !== undefined, wait: `${Math.max(0, order.value.indexOf(factor)) * SEGMENT_GAP_MS}ms`,
    years: years === undefined ? null : props.sealed ? '–' : signedYears(years), status: t.value.statusShort[one.status], value,
    peers: value && main && main.typical !== null ? `${t.value.peers} ${partValue(main.part, main.typical)}` : null,
  }];
}));
</script>

<template>
  <div class="factor-tiles">
    <component :is="tile.asks ? 'section' : 'button'" v-for="tile in tiles" :key="tile.factor" :type="tile.asks ? undefined : 'button'" :class="['tile', 'tone-card', { 'is-out': !tile.counted, 'is-linked': tile.counted && linked === tile.factor }]" :style="{ '--tone': tile.tone }"
      :aria-haspopup="tile.asks ? undefined : 'dialog'"
      @pointerenter="tile.counted && emit('link', tile.factor)" @pointerleave="emit('link', null)" @focus="tile.counted && emit('link', tile.factor)" @blur="emit('link', null)" @click="!tile.asks && emit('open', tile.factor, $event.currentTarget as HTMLElement)">
      <span class="label"><i aria-hidden="true" /><span>{{ t.factors[tile.factor] }}</span></span>
      <ObjectArt class="art" :name="FACTOR_ART[tile.factor]" :size="64" />
      <span v-if="tile.years !== null" :class="['value', { 'is-waiting': !sealed && !settled }]" :style="{ '--wait': settled ? tile.wait : '0ms' }"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ tile.years }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></span>
      <span v-else class="status">{{ tile.status }}</span>
      <template v-if="tile.asks">
        <p>{{ t.strengthAsk }}</p>
        <span class="answers">
          <button type="button" class="button button-primary" :disabled="busy" @click="emit('strength', true)">{{ t.strengthYes }}</button>
          <button v-if="canDecline" type="button" class="button button-secondary" :disabled="busy" @click="emit('strength', false)">{{ t.strengthNo }}</button>
        </span>
      </template>
      <FactorCurve v-else-if="tile.counted" class="curve" :report="tile.one" />
      <span v-if="tile.value" class="foot tabular-nums"><b>{{ tile.value }}</b><span v-if="tile.peers">{{ tile.peers }}</span></span>
    </component>
  </div>
</template>

<style scoped>
/* 尺寸、字号和 overview/PinTile.vue 一致；底色、描边走 .tone-card。 */
.factor-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
.tile { position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 4px; min-height: 196px; padding: 16px 18px 14px; color: inherit; font: inherit; text-align: start; }
button.tile { cursor: pointer; transition: translate var(--dur-base) var(--ease-out); }
button.tile:hover, button.tile.is-linked { translate: 0 -2px; }
.tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.art { position: absolute; top: 12px; right: 14px; }
.label { display: flex; align-items: center; gap: 6px; min-width: 0; padding-right: 68px; color: var(--muted); font-size: var(--fs-sm); }
.label > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.label i { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--tone); }
.value { display: flex; align-items: baseline; gap: 5px; transition: opacity 260ms ease var(--wait), transform 320ms var(--ease-out) var(--wait); }
.value.is-waiting { opacity: 0; transform: translateY(8px); }
.value strong { color: var(--ink); font-family: var(--font-num); font-size: 32px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.01em; line-height: 1.12; }
.value small { color: var(--muted); font-size: var(--fs-sm); }
.status { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; line-height: 36px; }
.curve { flex: 1 1 64px; margin-top: 4px; }
.foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; margin-top: auto; padding-top: 4px; color: var(--muted); font-size: var(--fs-xs); }
.foot b { color: var(--ink); font-weight: 600; }
p { margin: 2px 0 0; color: var(--ink); font-size: var(--fs-sm); line-height: 1.5; text-wrap: pretty; }
.answers { display: flex; flex-wrap: wrap; gap: 8px; margin: auto 0; padding: 6px 0; }
@media (max-width: 1020px) { .factor-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) { .factor-tiles { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { button.tile, .value { transition: none; } }
</style>

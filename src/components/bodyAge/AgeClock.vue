<script setup lang="ts">
/**
 * 赚回来还是走快了几年：一只和卡片同样底色的夜光表，一个钟点就是一年。
 * 短针停在 12 点，长针从 12 点滑开：年轻了几年往回滑，划出一道绿色的光；老了几年往前滑，光是橙的。
 * 给了 `start`（实际年龄）就是大表：整张表盘转到让长针停下来时正好朝左，指着旁边的估算年龄；实际年龄写在起点外面。
 * 空心圈是实际、实心点是估算，和身体年龄页那根竖条两头的记号一样。
 * 几年写在扇形里，针滑到哪就滚到几，三样由同一个数带着走；扇形太窄放不下时，数字走在针的前面。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { afterMotion } from '../../lib/motion/budget';
import { lessMotion } from '../../lib/motion/lessMotion';
import { plainYears } from './ageNumbers';
import { resultTone } from './factors';

const props = withDefaults(defineProps<{ /** 负数是年轻了。 */ years: number; size?: number; /** 写在起点上的数。 */ start?: string; /** 为假时长针停在 12 点，转真后滑过去。 */ swept?: boolean; /** 滑过去用多久（毫秒）；0 是直接跟到。 */ ms?: number }>(), { size: 96, start: '', swept: true, ms: 1300 });

/** 此刻滑到了几年：针、扇形、数字都读它。 */
const at = ref(0);
const moving = ref(false);
let frame = 0, alive = false;
const slide = () => {
  cancelAnimationFrame(frame);
  const to = props.swept ? props.years : 0, from = at.value;
  if (!props.swept || !props.ms || lessMotion()) { at.value = to; moving.value = false; return; }
  moving.value = true;
  const began = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, Math.max(0, now - began) / props.ms), eased = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
    at.value = p < 1 ? from + (to - from) * eased : to;
    if (p < 1) frame = requestAnimationFrame(step); else moving.value = false;
  };
  frame = requestAnimationFrame(step);
};
onMounted(() => { alive = true; if (props.ms) afterMotion(() => { if (alive) slide(); }); else slide(); });
watch(() => [props.years, props.swept], () => { if (alive) slide(); });
onBeforeUnmount(() => { alive = false; cancelAnimationFrame(frame); });

const side = computed(() => (props.years < 0 ? -1 : 1));
const degrees = computed(() => Math.min(345, Math.abs(at.value) * 30));
/** 停下时扇形够不够宽，决定数字写在扇形里还是走在针前面；滑的途中不换地方。 */
/** 大表的起点在几度：滑完正好停在正左边。 */
const turned = computed(() => (props.start ? 270 - side.value * Math.min(345, Math.abs(props.years) * 30) : 0));
/** 起点那个数写在表外；差得太少时让开一点，不挤到左边的大数字上。 */
const startAt = computed(() => {
  const turn = (270 - side.value * Math.min(310, Math.max(50, Math.abs(props.years) * 30))) * Math.PI / 180;
  return { left: `calc(50% + ${Math.sin(turn).toFixed(3)} * (50% + 29px))`, top: `calc(50% - ${Math.cos(turn).toFixed(3)} * (50% + 17px))` };
});
const roomy = computed(() => Math.abs(props.years) >= 2.6);
const spot = computed(() => {
  const turn = (roomy.value ? degrees.value / 2 : degrees.value + 62) * Math.PI / 180;
  const seen = roomy.value ? Math.min(1, Math.max(0, (degrees.value - 40) / 30)) : 1;
  if (props.start) { const real = turned.value * Math.PI / 180 + side.value * turn, wide = Math.abs(props.years) >= 10, out = wide ? 19 : 21; return { fontSize: wide ? 'calc(var(--size) * .13)' : undefined, left: `${50 + Math.sin(real) * out}%`, top: `${50 - Math.cos(real) * out}%`, opacity: seen }; }
  // 横着离中心至少 16：不压短针，也不贴外圈的那道光。
  return { left: `${50 + side.value * Math.max(roomy.value ? 16 : 19, Math.sin(turn) * 19)}%`, top: `${50 - Math.cos(turn) * 25}%`, opacity: seen };
});
/** 两格滚轮：小数那格一直跟着滚，个位等小数从 9 翻过去时才带上来。 */
const wheels = computed(() => {
  const exact = Math.abs(at.value) * 10, tenths = moving.value ? exact : Math.round(exact), whole = Math.floor(tenths / 10), last = tenths - whole * 10;
  return { tens: whole >= 10 ? Math.floor(whole / 10) : null, ones: whole % 10 + Math.max(0, last - 9), last };
});
const mark = computed(() => /[^\d]/.exec(plainYears(props.years))?.[0] ?? '.');
const HOURS = Array.from({ length: 12 }, (_, hour) => hour * 30);
/** 一圈里从 12 点起划到此刻的那一段；`side` 决定往哪边划。 */
const trace = computed(() => ({ 'stroke-dasharray': `${degrees.value} 360`, transform: side.value < 0 ? 'matrix(0 -1 -1 0 100 100)' : 'rotate(-90 50 50)' }));
const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
</script>

<template>
  <span class="age-clock" aria-hidden="true" :style="{ '--size': `${size}px`, '--tone': resultTone(years) }">
    <em v-if="start" class="start" :style="startAt">{{ start }}</em>
    <svg viewBox="0 0 100 100"><g :transform="`rotate(${turned} 50 50)`">
      <circle class="dial" cx="50" cy="50" r="49.4" />
      <template v-if="degrees">
        <circle class="sector" cx="50" cy="50" r="19.5" pathLength="360" v-bind="trace" />
        <circle class="arc" cx="50" cy="50" r="41.2" pathLength="360" v-bind="trace" />
      </template>
      <circle class="fine" cx="50" cy="50" r="45.4" pathLength="60" stroke-dasharray=".12 .88" stroke-dashoffset=".06" transform="rotate(-90 50 50)" />
      <path v-for="turn in HOURS" :key="turn" class="main" :d="turn ? 'M50 4.4V11.6' : 'M48.1 4.4V11.6M51.9 4.4V11.6'" :transform="`rotate(${turn} 50 50)`" />
      <path class="short" d="M50 54.500 47.700 49 48.500 30 50 27.200 51.500 30 52.300 49Z" />
      <path class="long" d="M50 57 48.300 49 49 18.500 50 14.800 51 18.500 51.700 49Z" :transform="`rotate(${degrees * side} 50 50)`" />
      <template v-if="start"><circle class="from" cx="50" cy="8.8" r="3" /><circle class="to" cx="50" cy="8.8" r="2.7" :transform="`rotate(${degrees * side} 50 50)`" /></template>
      <circle class="hub" cx="50" cy="50" r="3" /><circle class="pin" cx="50" cy="50" r="1" />
    </g></svg>
    <b :style="spot"><i v-if="wheels.tens !== null">{{ wheels.tens }}</i><i><u :style="{ transform: `translateY(${-wheels.ones / 11 * 100}%)` }"><s v-for="(digit, n) in STRIP" :key="n">{{ digit }}</s></u></i><em>{{ mark }}</em><i><u :style="{ transform: `translateY(${-wheels.last / 11 * 100}%)` }"><s v-for="(digit, n) in STRIP" :key="n">{{ digit }}</s></u></i></b>
  </span>
</template>

<style scoped>
/* 一只平的表：盘面和卡片同一种底色，时标和指针用墨色，只有走过的那几年上色。 */
.age-clock { position: relative; display: block; flex: none; width: var(--size); height: var(--size); }
.start { position: absolute; height: auto; color: var(--ink); font-family: var(--font-num); font-size: var(--fs-xl); font-style: normal; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1; translate: -50% -50%; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; }
circle, path { fill: none; }
.dial { fill: color-mix(in srgb, var(--ink) 4%, var(--mat-card-solid)); stroke: color-mix(in srgb, var(--ink) 16%, transparent); stroke-width: .7; }
.fine { stroke: color-mix(in srgb, var(--ink) 34%, transparent); stroke-width: 1.800; }
.main { stroke: color-mix(in srgb, var(--ink) 82%, transparent); stroke-width: 1.900; }
.sector { stroke: color-mix(in srgb, var(--tone) 13%, transparent); stroke-width: 39; }
.arc { stroke: var(--tone); stroke-width: 4.400; }
.short, .hub, .to { fill: var(--ink); }
.long { fill: var(--tone); }
.from { fill: var(--mat-card-solid); stroke: var(--ink); stroke-width: 1.500; }
.pin { fill: var(--mat-card-solid); }
b { position: absolute; display: flex; height: 1.1em; overflow: hidden; color: var(--ink); font-family: var(--font-num); font-size: calc(var(--size) * .16); font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.02em; line-height: 1.1; translate: -50% -50%; }
i, b em { display: block; height: 1.1em; font-style: normal; }
u { display: block; text-decoration: none; }
s { display: block; height: 1.1em; text-decoration: none; }
</style>

<script setup lang="ts">
/* 一根杠和一排片：点下面的片，两头各上一片；点杠上的片，取下最外面那一片。
 * 照真的来：片只能从套筒外端进出，先上的在里、后上的在外，前一片没出去后一片不进来，所以谁也不会从谁中间穿过去。
 * 上和下走同一条路：从杠头外侧稍低处抬上来、对准、滑到底；取下时原路滑出去、落下去。
 * 片是 26 度侧看的图；每片上面再盖一截它左边露出来的杠，套筒才像真的穿过片孔。 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { formatNumber } from '../../../lib/format';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { createSpring } from '../../../lib/motion/spring';
import { paced } from '../../../lib/motion/timing';
import type { WeightUnit } from '../../../lib/strength/logDraft';
import { BAR_WEIGHT, PLATE_GAP, plateFits, plateOf, PLATES, platesFor, SLEEVE_END, SLEEVE_START, stackWeight } from '../../../lib/strength/plates';
import { useExerciseText } from './useExerciseText';

const props = defineProps<{ weight: number | null; unit: WeightUnit }>();
const emit = defineEmits<{ 'update:weight': [number] }>();
const { t } = useExerciseText();

const art = import.meta.glob('../../../assets/plates/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
const picture = (name: string) => art[`../../../assets/plates/${name}.webp`]!;

/* ---------- 每边挂着什么 ---------- */
/** 要挂成的样子，从里到外。 */
let want: number[] = [];
const hung = shallowRef<readonly number[]>([]);
interface Disc { uid: number; value: number; x: number; v: number; out: boolean; landed: boolean }
let nextUid = 1;
const discs = shallowRef<Disc[]>([]);
/** 滑到杠头外面多远就看不见了。 */
const AWAY = 0.2;

const hint = ref(false);
let raf = 0;
let before = 0;
const frame = ref(0);
/** 上一片落到位，整根杠往下沉一点点。 */
const sink = createSpring(0, () => { frame.value += 1; }, 260, 19);

const plan = () => {
  const kept = discs.value.filter((disc) => !disc.out);
  let same = 0;
  while (same < kept.length && same < want.length && kept[same]!.value === want[same]) same += 1;
  kept.slice(same).forEach((disc) => { disc.out = true; disc.landed = false; });
  // 正往外走的那片又要了：就地掉头。
  for (const disc of discs.value.slice(same)) { if (!disc.out || disc.value !== want[same]) break; disc.out = false; same += 1; }
  if (discs.value.some((disc) => disc.out) || same >= want.length) return;
  discs.value = [...discs.value, ...want.slice(same).map((value, i): Disc => ({ uid: nextUid++, value, x: SLEEVE_END + AWAY + i * 0.07, v: 0, out: false, landed: false }))];
};
const settle = () => {
  discs.value = [];
  let x = SLEEVE_START;
  discs.value = want.map((value) => { const disc = { uid: nextUid++, value, x, v: 0, out: false, landed: true }; x += plateOf(props.unit, value).depth + PLATE_GAP; return disc; });
  frame.value += 1;
};
const tick = (now: number) => {
  const dt = Math.min(0.04, Math.max(0.001, (now - before) / 1000));
  before = now;
  plan();
  const steps = Math.ceil(dt / 0.004);
  const h = dt / steps;
  let busy = false;
  for (let n = 0; n < steps; n += 1) {
    let seat = SLEEVE_START;
    let wall = -Infinity;
    let wallSpeed = 0;
    let gone = 0;
    const last = discs.value.length - 1;
    discs.value.forEach((disc, i) => {
      const { depth } = plateOf(props.unit, disc.value);
      const to = disc.out ? SLEEVE_END + AWAY + 0.06 + 0.06 * gone : seat + (hint.value && i === last ? 0.014 : 0);
      if (disc.out) gone += 1; else seat += depth + PLATE_GAP;
      const [k, c] = disc.out ? [44, 12.6] : [58, 15.2];
      disc.v += ((to - disc.x) * k - disc.v * c) * h;
      disc.x += disc.v * h;
      if (disc.x < wall) { disc.x = wall; disc.v = Math.max(disc.v, wallSpeed); }
      wall = disc.x + depth + PLATE_GAP;
      wallSpeed = disc.v;
      if (!disc.out && !disc.landed && disc.x - to < 0.006) { disc.landed = true; sink.go(0, 30 + plateOf(props.unit, disc.value).radius * 260); }
      if (disc.out || Math.abs(disc.x - to) > 0.0004 || Math.abs(disc.v) > 0.002) busy = true;
    });
  }
  if (discs.value.some((disc) => disc.out && disc.x > SLEEVE_END + AWAY)) discs.value = discs.value.filter((disc) => !disc.out || disc.x <= SLEEVE_END + AWAY);
  frame.value += 1;
  raf = busy || discs.value.length !== want.length ? requestAnimationFrame(tick) : 0;
};
const run = () => {
  if (lessMotion() || document.hidden) { settle(); return; }
  if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); }
};
const hang = (stack: number[]) => { want = stack; hung.value = stack; run(); };
watch(hint, run);

/* ---------- 重量和片互相跟着 ---------- */
/** 刚刚是点片点出来的重量：不用再反过来凑一遍。 */
let mine: number | null = null;
let late = 0;
watch(() => [props.weight, props.unit] as const, ([weight, unit], old) => {
  window.clearTimeout(late);
  if (unit !== old[1]) { want = platesFor(unit, weight ?? 0); hung.value = want; settle(); return; }
  if (weight === mine) return;
  // 数字还在拨：等停一下再动片，不然一路上上下下。
  late = window.setTimeout(() => { if (weight === null || stackWeight(unit, want) !== weight) hang(platesFor(unit, weight ?? 0)); }, 160);
});
want = platesFor(props.unit, props.weight ?? 0);
hung.value = want;
settle();

const say = (weight: number) => { mine = Math.round(weight * 100) / 100; emit('update:weight', mine); };
const now = () => Math.max(BAR_WEIGHT[props.unit], props.weight ?? 0);
const add = (value: number) => { if (plateFits(props.unit, want, value)) { window.clearTimeout(late); hang([...want, value]); say(now() + 2 * value); } };
const takeOff = () => { const value = want[want.length - 1]; if (value !== undefined) { window.clearTimeout(late); hang(want.slice(0, -1)); say(now() - 2 * value); } };

/* ---------- 画 ---------- */
const HEIGHT = 156;
const COS = Math.cos((26 * Math.PI) / 180);
const SIN = Math.sin((26 * Math.PI) / 180);
const stage = ref<HTMLElement | null>(null);
const rig = ref<HTMLElement | null>(null);
const width = ref(560);
/** 一米画成多少像素；窄处整根缩小。出图时是 660。 */
const scale = computed(() => Math.min(290, (width.value / 2 - 30) / (SLEEVE_END * COS)));
const bar = computed(() => ({ width: (982 * scale.value) / 660, height: (60 * scale.value) / 660 }));
const barStyle = computed(() => ({ width: `${bar.value.width}px`, height: `${bar.value.height}px`, left: `${width.value / 2 - bar.value.width / 2}px`, top: `${HEIGHT / 2 - bar.value.height / 2}px` }));
const xOf = (along: number) => width.value / 2 + along * COS * scale.value;
/** 杠只露出某个圆面左边的那一截。 */
const cut = (along: number, radius: number) => {
  const x = xOf(along) - (width.value / 2 - bar.value.width / 2);
  if (x <= 0) return 'inset(0 100% 0 0)';
  const middle = bar.value.height / 2;
  const [rx, ry] = [radius * SIN * scale.value, radius * scale.value];
  return `path("M-2 -2H${x}V${middle - ry}A${rx} ${ry} 0 0 1 ${x} ${middle + ry}V${bar.value.height + 2}H-2Z")`;
};
const imageSize = (radius: number, depth: number) => ({ w: (2 * Math.ceil((radius * SIN + depth * COS) * 660 + 4) * scale.value) / 660, h: (2 * Math.ceil(radius * 660 + 4) * scale.value) / 660 });
const drawn = computed(() => {
  void frame.value;
  return discs.value.flatMap((disc) => {
    const { radius, depth } = plateOf(props.unit, disc.value);
    const { w, h } = imageSize(radius, depth);
    const off = Math.min(1, Math.max(0, (disc.x + depth * 0.5 - SLEEVE_END) / AWAY));
    const fade = Math.min(1, Math.max(0, (off - 0.45) / 0.55));
    return [disc.x, -disc.x - depth].map((along, side) => ({
      key: `${disc.uid}-${side}`, src: picture(`${props.unit}-${disc.value}-bar`),
      layer: { zIndex: Math.round(300 - along * 200), opacity: 1 - fade * fade * (3 - 2 * fade) },
      plate: { width: `${w}px`, height: `${h}px`, transform: `translate(${(xOf(along) - w / 2).toFixed(2)}px, ${(HEIGHT / 2 - h / 2 + off * off * 30).toFixed(2)}px)` },
      cover: { ...barStyle.value, clipPath: cut(along, 0.0248) },
    }));
  });
});
const lift = computed(() => { void frame.value; return `translateY(${sink.x.toFixed(2)}px)`; });

/** 做完一组：连杠带片推起来一次。 */
const press = () => {
  if (lessMotion()) return;
  rig.value?.animate([{ transform: 'none' }, { transform: 'translateY(5px)', offset: 0.16 }, { transform: 'translateY(-20px)', offset: 0.5 }, { transform: 'translateY(3px)', offset: 0.86 }, { transform: 'none' }], { duration: paced(760), easing: 'ease-in-out' });
};
defineExpose({ press });

const tray = computed(() => PLATES[props.unit].map(({ value, radius, depth }) => {
  // 托盘里那张是 64 度的图，255 像素一片 20 公斤。
  const px = 0.408;
  const [sin, cos] = [Math.sin((64 * Math.PI) / 180), Math.cos((64 * Math.PI) / 180)];
  return { value, src: picture(`${props.unit}-${value}-pick`), full: !plateFits(props.unit, hung.value, value), style: { width: `${2 * Math.ceil((radius * sin + depth * cos) * 555.6 + 4) * px}px`, height: `${2 * Math.ceil(radius * 555.6 + 4) * px}px` } };
}));

let sized: ResizeObserver | null = null;
onMounted(() => { const measure = () => { width.value = stage.value?.offsetWidth || width.value; }; measure(); sized = new ResizeObserver(measure); sized.observe(stage.value!); });
onBeforeUnmount(() => { cancelAnimationFrame(raf); window.clearTimeout(late); sink.stop(); sized?.disconnect(); });
</script>

<template>
  <div class="bar-stage">
    <div ref="stage" class="bar-room" :style="{ height: `${HEIGHT}px` }" aria-hidden="true">
      <div ref="rig" class="rig">
        <div class="sink" :style="{ transform: lift }">
          <img :src="picture('barbell')" alt="" draggable="false" :style="barStyle">
          <img :src="picture('barbell')" alt="" draggable="false" :style="{ ...barStyle, clipPath: cut(0.426, 0.0385), zIndex: 300 }">
          <div v-for="each in drawn" :key="each.key" class="disc" :style="each.layer">
            <img class="plate" :src="each.src" alt="" draggable="false" :style="each.plate" @pointerenter="hint = true" @pointerleave="hint = false" @click="takeOff">
            <img :src="picture('barbell')" alt="" draggable="false" :style="each.cover">
          </div>
        </div>
      </div>
    </div>
    <div class="tray" role="group" :aria-label="t.plates">
      <button v-for="plate in tray" :key="plate.value" type="button" :disabled="plate.full" :aria-label="t.addPlates(formatNumber(plate.value), unit)" @click="add(plate.value)">
        <img :src="plate.src" alt="" draggable="false" :style="plate.style"><span>{{ formatNumber(plate.value) }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.bar-stage { display: grid; gap: 4px; min-width: 0; }
.bar-room { position: relative; isolation: isolate; }
.rig, .sink, .disc { position: absolute; inset: 0; }
.disc, .bar-room img { pointer-events: none; }
.bar-room img { position: absolute; top: 0; left: 0; max-width: none; }
.bar-room .plate { clip-path: ellipse(50% 50%); pointer-events: auto; cursor: pointer; }
.tray { display: grid; grid-template-columns: 1.24fr 1.08fr .94fr .84fr .8fr; align-items: end; }
.tray button { display: grid; justify-items: center; gap: 4px; min-width: 0; padding: 4px 0 6px; border: 0; border-radius: 20px; background: none; color: var(--muted); font: 600 var(--fs-sm) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: opacity 260ms ease, color 200ms ease; }
.tray img { max-width: 100%; object-fit: contain; filter: drop-shadow(0 5px 5px rgb(0 0 0 / .26)); transition: transform 420ms cubic-bezier(.22, 1, .36, 1); }
.tray button:hover:not(:disabled) { color: var(--ink); }
.tray button:hover:not(:disabled) img { transform: translateY(-4px); }
.tray button:active:not(:disabled) img { transform: translateY(1px) scale(.96); transition-duration: 90ms; }
.tray button:disabled { opacity: .3; cursor: default; }
.tray button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .tray button, .tray img { transition: none; } }
</style>

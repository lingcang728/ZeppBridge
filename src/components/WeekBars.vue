<script setup lang="ts">
/* 七天七根柱子，最后一根是今天。指着、按住拖、方向键都能逐天看；停在哪天由外面的大数字说。 */
import { computed } from 'vue';

const props = defineProps<{
  /** 从六天前到今天；没有读数是 null。 */
  values: readonly (number | null)[];
  days: readonly string[];
  /** 自己平时的水平，画一条细虚线。 */
  usual?: number | null;
  /** 从零开始画（时长、次数）；不从零开始的（心率这类）只比高低。 */
  fromZero?: boolean;
  color: string;
  label: string;
  /** 读屏念的每一天。 */
  spoken: readonly string[];
}>();
const at = defineModel<number | null>({ default: null });

const levels = computed(() => {
  const real = [...props.values, props.usual ?? null].filter((value): value is number => value !== null);
  const high = Math.max(...real, 0), low = props.fromZero ? 0 : Math.min(...real) - Math.max(1, high - Math.min(...real)) * 0.9;
  const share = (value: number | null) => (value === null || high <= low ? 0 : Math.max(0.03, (value - low) / (high - low)) * 92);
  return { bars: props.values.map(share), usual: props.usual == null || !real.length ? null : share(props.usual) };
});

const pick = (event: PointerEvent) => {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  at.value = Math.min(6, Math.max(0, Math.floor((event.clientX - box.left) / box.width * 7)));
};
const down = (event: PointerEvent) => { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); pick(event); };
const leave = () => { at.value = null; };
const lift = (event: PointerEvent) => { if (event.pointerType !== 'mouse') leave(); };
const key = (event: KeyboardEvent) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (event.key === 'Escape' && at.value !== null) { event.stopPropagation(); leave(); return; }
  if (!by) return;
  event.preventDefault();
  at.value = at.value === null ? 6 : Math.min(6, Math.max(0, at.value + by));
};
</script>

<template>
  <div class="week-bars" :class="{ picking: at !== null }" :style="{ '--tone': color }" tabindex="0" role="slider" :aria-label="label" aria-valuemin="1" aria-valuemax="7" :aria-valuenow="(at ?? 6) + 1" :aria-valuetext="spoken[at ?? 6]"
    @pointerdown="down" @pointermove="pick" @pointerup="lift" @pointerleave="leave" @pointercancel="leave" @keydown="key" @blur="leave">
    <span class="plot">
      <i v-if="levels.usual !== null" class="usual" :style="{ transform: `translateY(${-levels.usual}%)` }" />
      <span v-for="(level, index) in levels.bars" :key="index" :class="['bar', { today: index === 6, on: index === at, none: values[index] === null }]"><i :style="{ transform: `translateY(${100 - level}%)` }" /></span>
    </span>
    <span class="days" aria-hidden="true"><b v-for="(day, index) in days" :key="index" :class="{ on: index === (at ?? 6) }">{{ day }}</b></span>
  </div>
</template>

<style scoped>
.week-bars { display: grid; gap: 9px; min-width: 0; border-radius: 12px; cursor: default; touch-action: pan-y; user-select: none; }
.week-bars:focus-visible { outline: 2px solid var(--focus); outline-offset: 6px; }
.plot { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); height: var(--plot, 124px); }
.usual { position: absolute; inset: 0; border-bottom: 1.5px dashed color-mix(in srgb, var(--ink) 24%, transparent); pointer-events: none; transition: transform var(--dur-std) var(--ease-enter); }
.bar { position: relative; justify-self: center; width: min(46px, 64%); height: 100%; overflow: hidden; border-radius: 10px; }
.bar i { position: absolute; inset: 0; border-radius: 10px 10px 0 0; background: var(--tone); opacity: .42; transition: transform 520ms var(--ease-out), background-color 420ms ease, opacity 180ms ease; }
.bar.today i { opacity: 1; }
.picking .bar i { opacity: .28; }
.picking .bar.on i { opacity: 1; }
/* 那天没有读数：只留一小截底，不画成零。 */
.bar.none i { background: color-mix(in srgb, var(--ink) 30%, transparent); transform: translateY(97%) !important; }
.days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.days b { overflow: hidden; color: var(--subtle); font-size: var(--fs-xs); font-weight: 400; line-height: 1.3; text-align: center; white-space: nowrap; transition: color 180ms ease; }
.days .on { color: var(--ink); font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .usual, .bar i, .days b { transition: none; } }
</style>

<script setup lang="ts">
/* 七天，最后一天是今天。同样七根柱子有三种站法：立在轴上（训练、压力）、按睡着到醒来悬着（睡眠）、缩成曲线上的点（静息心率、HRV）。
   换一项时每一根从此刻的样子变过去，不撤掉重来。指着、按住拖、方向键都能逐天看；停在哪天由外面的大数字说。 */
import { computed, shallowRef, useId, watch } from 'vue';
import ObjectArt from './art/ObjectArt.vue';
import { monotonePath } from '../lib/monotonePath';

export type WeekShape = 'bar' | 'span' | 'curve';
const props = defineProps<{
  shape: WeekShape;
  /** 从六天前到今天；没有读数是 null。 */
  values: readonly (number | null)[];
  /** 睡着、醒来各是几点（同一把尺上的小时数），`shape` 是 span 时用。 */
  spans: readonly (readonly [number, number] | null)[];
  /** 那天练的东西，立在柱子顶上。 */
  arts: readonly (string | null)[];
  showArts: boolean;
  days: readonly string[];
  label: string;
  /** 读屏念的每一天。 */
  spoken: readonly string[];
}>();
const at = defineModel<number | null>({ default: null });

/** 每一根的下沿和高度，占图高的几分之几。 */
interface Box { low: number; tall: number }
const boxes = computed<(Box | null)[]>(() => {
  if (props.shape === 'span') {
    const real = props.spans.filter((span): span is readonly [number, number] => span !== null);
    const first = Math.min(...real.map((span) => span[0])), last = Math.max(...real.map((span) => span[1]));
    const room = Math.max(1, last - first);
    // 早的在上、晚的在下；上下各留一点，悬着的柱子不贴边。
    return props.spans.map((span) => span && { low: 0.1 + ((last - span[1]) / room) * 0.86, tall: ((span[1] - span[0]) / room) * 0.86 });
  }
  const real = props.values.filter((value): value is number => value !== null);
  const high = Math.max(...real, 0), least = Math.min(...real);
  if (props.shape === 'curve') return props.values.map((value) => (value === null ? null : { low: high > least ? 0.24 + ((value - least) / (high - least)) * 0.64 : 0.55, tall: 0 }));
  return props.values.map((value) => (value ? { low: 0, tall: value / high } : null));
});
const style = (index: number) => {
  const box = boxes.value[index];
  if (!box) return { bottom: '0%', height: '0%' };
  if (props.shape === 'curve') return { bottom: `calc(${(box.low * 100).toFixed(2)}% - 7px)`, height: '14px' };
  // 顶上要立一张图时，柱子最高只到图底下。
  const height = props.showArts ? `calc((100% - 54px) * ${box.tall.toFixed(4)})` : `${(box.tall * (props.shape === 'bar' ? 96 : 100)).toFixed(2)}%`;
  return { bottom: `${(box.low * 100).toFixed(2)}%`, height };
};
/** 图跟着训练那一项的柱子站；换到别的项时留在原处淡掉。 */
const artAt = shallowRef<string[]>([]);
watch([boxes, () => props.showArts], () => { if (props.showArts) artAt.value = boxes.value.map((box) => `calc((100% - 54px) * ${(box?.tall ?? 0).toFixed(4)} + 6px)`); }, { immediate: true });

const fillId = useId();
const X = (index: number) => ((index + 0.5) / 7) * 700;
/** 曲线只在自己那两项里换形状，换走时按最后的样子淡掉。 */
const line = shallowRef({ path: '', area: '' });
watch(boxes, () => {
  if (props.shape !== 'curve') return;
  const points = boxes.value.flatMap((box, index) => (box ? [{ x: X(index), y: (1 - box.low) * 100 }] : []));
  const path = monotonePath(points);
  line.value = { path, area: path && `${path} L${points.at(-1)!.x.toFixed(1)} 100 L${points[0]!.x.toFixed(1)} 100 Z` };
}, { immediate: true });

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
  <div class="week-bars" :class="[shape, { picking: at !== null }]" tabindex="0" role="slider" :aria-label="label" aria-valuemin="1" aria-valuemax="7" :aria-valuenow="(at ?? 6) + 1" :aria-valuetext="spoken[at ?? 6]"
    @pointerdown="down" @pointermove="pick" @pointerup="lift" @pointerleave="leave" @pointercancel="leave" @keydown="key" @blur="leave">
    <span class="plot">
      <svg viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient :id="fillId" x1="0" x2="0" y1="0" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient></defs><path :fill="`url(#${fillId})`" :d="line.area" /><path class="line" :d="line.path" /></svg>
      <span v-for="(_, index) in values" :key="index" :class="['day', { today: index === 6, on: index === at, none: !boxes[index] }]" :style="{ '--i': index }">
        <i :style="style(index)" />
        <span v-if="arts[index]" :class="['art', { shown: showArts }]" :style="{ bottom: artAt[index] }"><ObjectArt :name="arts[index]!" :size="44" flat /></span>
      </span>
    </span>
    <span class="days" aria-hidden="true"><b v-for="(day, index) in days" :key="index" :class="{ on: index === (at ?? 6) }">{{ day }}</b></span>
  </div>
</template>

<style scoped>
.week-bars { display: grid; min-width: 0; border-radius: 12px; cursor: default; touch-action: pan-y; user-select: none; }
.week-bars:focus-visible { outline: 2px solid var(--focus); outline-offset: 6px; }
.plot { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); height: var(--plot, 160px); }
svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; opacity: 0; pointer-events: none; transition: opacity 260ms ease; }
.curve svg { opacity: 1; transition: opacity 360ms ease 160ms; }
path { transition: d 520ms var(--ease-out); }
.line { fill: none; stroke: var(--tone); stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
stop { stop-color: var(--tone); stop-opacity: .34; }
stop + stop { stop-opacity: 0; }
.day { position: relative; }
.day i { position: absolute; left: calc(50% - 7px); width: 14px; min-height: 14px; border-radius: 7px; background: linear-gradient(rgba(255, 255, 255, .16), rgba(0, 0, 0, .14)), var(--tone); opacity: .6;
  transition: bottom 520ms var(--ease-out), height 520ms var(--ease-out), opacity 200ms ease, scale 260ms var(--ease-out), box-shadow 260ms ease; transition-delay: calc(var(--i) * 16ms), calc(var(--i) * 16ms), 0s, 0s, 0s; }
.day.today i, .day.on i { opacity: 1; }
.picking .day:not(.on) i { opacity: .3; }
.curve .day i, .curve.picking .day:not(.on) i { opacity: 1; box-shadow: 0 0 0 4px var(--surface); }
.curve .day.on i { scale: 1.35; }
/* 那天没练、没有读数：空着，不画一截假底。 */
.week-bars .day.none i { opacity: 0; box-shadow: none; }
.art { position: absolute; left: calc(50% - 22px); opacity: 0; scale: .5; filter: drop-shadow(0 6px 5px var(--object-shadow)); pointer-events: none; transition: opacity 200ms ease, scale 260ms var(--ease-out); }
.art.shown { opacity: 1; scale: 1; transition: opacity 300ms ease 160ms, scale 420ms var(--ease-out) 160ms; }
.day.on .art.shown { scale: 1.14; transition-delay: 0s; }
.days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); margin-top: 5px; padding-top: 7px; border-top: 2px solid color-mix(in srgb, var(--ink) 18%, transparent); }
.days b { overflow: hidden; color: var(--subtle); font-size: var(--fs-xs); font-weight: 400; line-height: 1.3; text-align: center; white-space: nowrap; transition: color 180ms ease; }
.days .on { color: var(--ink); font-weight: 700; }
@media (prefers-reduced-motion: reduce) { svg, .curve svg, path, .day i, .art, .art.shown, .days b { transition: none; } }
</style>

<script setup lang="ts">
/* 一块像素画布：尺寸跟着外面的盒子走，铺满最近的定位祖先，自己不占排版——
   以前它在文档流里，取整多出的那一点会把盒子撑高，盒子变高又让画布再长一点，某些窗口高度下永远停不下来，
   长到浏览器的上限就整块变白。
  `play` 第一次变成 true 时从头点亮一遍，之后一直亮着。 */
import { inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';

const props = withDefaults(defineProps<{
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number, lit: number) => void;
  /** null = 不放点亮；false = 还没点亮（留着淡底）；true = 点亮。 */
  play?: boolean | null;
  ms?: number;
  /** 等多久再开始点亮（毫秒）。 */
  delay?: number;
}>(), { play: null, ms: 1000, delay: 0 });
const emit = defineEmits<{ /** 点亮放完了；不用放的话一挂上就算放完。 */ done: [] }>();
const canvas = ref<HTMLCanvasElement | null>(null);
/** 牌已经翻走：剩下的一帧画完，别和翻牌抢时间。 */
const passed = inject<Ref<boolean | undefined> | null>('pixelPassed', null);
let lit = props.play === null || lessMotion() ? 1 : 0;
let raf = 0;
let observer: ResizeObserver | null = null;

const paint = () => {
  const el = canvas.value;
  const width = el?.offsetWidth ?? 0;
  const height = el?.offsetHeight ?? 0;
  const ctx = el?.getContext('2d');
  if (!el || !ctx || !width || !height) return;
  const density = Math.min(2, window.devicePixelRatio || 1);
  if (el.width !== Math.round(width * density) || el.height !== Math.round(height * density)) {
    el.width = Math.round(width * density);
    el.height = Math.round(height * density);
  }
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.clearRect(0, 0, width, height);
  props.draw(ctx, width, height, lit);
};
const light = () => {
  if (lit >= 1) return;
  const from = performance.now() + paced(props.delay);
  const span = Math.max(1, paced(props.ms));
  let drawn = 0;
  const step = (now: number) => {
    // 一格一格亮，每秒画三十次就够：地图、日历一次要画几千格。
    if (now - drawn < 30 && now - from < span) { raf = requestAnimationFrame(step); return; }
    drawn = now;
    lit = passed?.value ? 1 : Math.min(1, Math.max(0, (now - from) / span));
    paint();
    if (lit < 1) raf = requestAnimationFrame(step);
    else emit('done');
  };
  raf = requestAnimationFrame(step);
};
watch(() => props.play, (play) => { if (play) light(); });
watch(() => props.draw, () => { void nextTick(paint); });
onMounted(() => {
  paint();
  observer = new ResizeObserver(paint);
  if (canvas.value) observer.observe(canvas.value);
  if (lit >= 1) emit('done');
  else if (props.play) light();
});
onBeforeUnmount(() => { cancelAnimationFrame(raf); observer?.disconnect(); });
</script>

<template><canvas ref="canvas" class="pixel-canvas" aria-hidden="true" @contextrestored="paint" /></template>

<style scoped>
.pixel-canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
</style>

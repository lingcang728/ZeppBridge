<script setup lang="ts">
/* 偏离的那一项最近两周每晚的读数：一条「平时」的虚线，每晚一个点，偏开的那几晚从虚线上长出一截。
   点按离平时多远摆高低，昨晚那点最大。画布宽多少就画多少，不拉伸。 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{ nights: readonly { date: string; value: number }[]; usual: number; label: string }>();
const host = ref<HTMLElement | null>(null);
const size = ref({ w: 320, h: 96 });
let watcher: ResizeObserver | null = null;
onMounted(() => {
  const read = () => { if (host.value?.clientWidth) size.value = { w: host.value.clientWidth, h: host.value.clientHeight }; };
  read();
  watcher = new ResizeObserver(read);
  watcher.observe(host.value!);
});
onBeforeUnmount(() => watcher?.disconnect());

const reach = computed(() => Math.max(1, ...props.nights.map((night) => Math.abs(night.value - props.usual))));
const mid = computed(() => {
  // 偏上的时候把虚线放低，给偏开的那截留地方。
  const up = Math.max(0, ...props.nights.map((night) => night.value - props.usual)), down = Math.max(0, ...props.nights.map((night) => props.usual - night.value));
  return 12 + (size.value.h - 24) * (up / Math.max(up + down, 0.001));
});
const scale = computed(() => {
  const up = Math.max(0, ...props.nights.map((night) => night.value - props.usual)), down = Math.max(0, ...props.nights.map((night) => props.usual - night.value));
  return (size.value.h - 24) / Math.max(up + down, reach.value);
});
const dots = computed(() => props.nights.map((night, index) => {
  const x = 10 + (index / Math.max(1, props.nights.length - 1)) * (size.value.w - 24);
  const recent = index >= props.nights.length - 2 && Math.abs(night.value - props.usual) > reach.value * 0.5;
  return { x, y: mid.value - (night.value - props.usual) * scale.value, on: recent, last: index === props.nights.length - 1 };
}));
</script>

<template>
  <div ref="host" class="nights" role="img" :aria-label="label">
    <svg :width="size.w" :height="size.h" :viewBox="`0 0 ${size.w} ${size.h}`" aria-hidden="true">
      <line x1="4" :x2="size.w - 4" :y1="mid" :y2="mid" class="usual" />
      <g v-for="(dot, index) in dots" :key="index" :class="{ on: dot.on }" :style="{ '--i': index }">
        <line :x1="dot.x" :x2="dot.x" :y1="mid" :y2="dot.y" class="stem" />
        <circle :cx="dot.x" :cy="dot.y" :r="dot.last ? 7 : dot.on ? 5 : 3.4" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.nights { position: relative; min-width: 0; height: 96px; }
svg { position: absolute; inset: 0; overflow: visible; }
.usual { stroke: var(--ink); stroke-width: 1.5; stroke-dasharray: 2 5; stroke-linecap: round; opacity: .34; }
.stem { stroke: var(--ink); stroke-width: 2; stroke-linecap: round; opacity: .14; }
circle { fill: color-mix(in srgb, var(--ink) 44%, var(--mat-card-solid)); }
.on .stem { stroke: var(--tone); stroke-width: 3; opacity: .55; }
.on circle { fill: var(--tone); }
g { animation: night-in 420ms var(--ease-out) backwards; animation-delay: calc(var(--i) * 18ms); }
@keyframes night-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { g { animation: none; } }
</style>

<script setup lang="ts">
/**
 * 同一个位置上换一样东西（按时间 ↔ 按距离的滚轮、换运动后跟着换的子类型）：旧的往左淡出、新的从右边进来，
 * 外框的宽高从旧的平滑变到新的，后面的内容跟着让位，不跳。`swap` 变了才算换；里面空着就是收到零。
 */
import { ref } from 'vue';
import { lessMotion } from '../lib/motion/lessMotion';
import { paced } from '../lib/motion/timing';

defineProps<{ swap: string | number }>();
const box = ref<HTMLElement | null>(null);
const EASE = 'cubic-bezier(.3, .8, .25, 1)';
let from: { w: number; h: number } | null = null;
let sizing: Animation | null = null;

const beforeLeave = (el: Element) => {
  const pane = el as HTMLElement;
  if (!box.value) return;
  from = { w: box.value.offsetWidth, h: box.value.offsetHeight };
  Object.assign(pane.style, { position: 'absolute', top: '0', left: '0', width: `${Math.ceil(pane.getBoundingClientRect().width)}px`, maxWidth: 'none' });
};
const leave = (el: Element, done: () => void) => {
  if (lessMotion()) { done(); return; }
  el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-14px)' }], { duration: paced(180), easing: 'ease-out', fill: 'forwards' }).finished.then(done, done);
};
const enter = (el: Element, done: () => void) => {
  const pane = el as HTMLElement;
  const host = box.value;
  if (lessMotion() || !host || !from) { done(); return; }
  sizing?.cancel();
  const to = { w: host.offsetWidth, h: host.offsetHeight };
  const start = from;
  from = null;
  // 外框在变宽变窄时，里面按最终的宽排，胶囊不会一路重新折行。
  Object.assign(pane.style, { width: `${Math.ceil(pane.getBoundingClientRect().width)}px`, maxWidth: 'none' });
  host.style.overflow = 'clip';
  const run = host.animate([{ width: `${start.w}px`, height: `${start.h}px` }, { width: `${to.w}px`, height: `${to.h}px` }], { duration: paced(380), easing: EASE });
  sizing = run;
  const free = () => { if (sizing !== run) return; sizing = null; host.style.overflow = ''; };
  run.finished.then(free, free);
  const settle = () => { pane.style.width = pane.style.maxWidth = ''; done(); };
  pane.animate([{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], { duration: paced(340), delay: paced(70), easing: EASE, fill: 'backwards' }).finished.then(settle, settle);
};
</script>

<template>
  <div ref="box" class="swap-box">
    <Transition :css="false" @before-leave="beforeLeave" @leave="leave" @enter="enter"><div :key="swap" class="swap-pane"><slot /></div></Transition>
  </div>
</template>

<style scoped>
.swap-box { position: relative; max-width: 100%; overflow-clip-margin: 6px; }
.swap-pane { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; width: max-content; max-width: 100%; }
</style>

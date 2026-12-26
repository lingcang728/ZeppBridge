<script setup lang="ts">
/**
 * 估算年龄的大数字。一位一只十面的鼓，和老虎机的滚轮一样绕着横轴往下转，上下露出一点邻近的数字；
 * 转一圈多（拉杆拉得远就多转几圈）停在真实的数上。只动 transform。转的时候再点一下或按 Esc 直接落定。
 */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { exemptFromSettle, hurryAnimation, onMotionEscape } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import { formatNumber } from '../../lib/format';
import { reelDigits, reelStart } from './reel';

const emit = defineEmits<{ moving: [moving: boolean] }>();
const FIRST_MS = paced(900);
const EACH_MS = paced(260);
/** 一面占多少度。 */
const STEP = 36;

const root = ref<HTMLElement | null>(null);
/** 每只鼓停在哪个数。 */
const shown = ref<number[]>([0]);
/** 还没有数：第一面写成「–」。转起来以后换回 0。 */
const dash = ref(true);
/** 小数点怎么写跟着语言走。 */
const point = computed(() => formatNumber(0.5, { minimumFractionDigits: 1 }).replace(/[\p{Nd}]/gu, ''));
const moving = ref(false);
let run = 0;
let rolling: Animation[] = [];
let looping = false;

const drums = () => [...(root.value?.querySelectorAll<HTMLElement>('.drum') ?? [])];
/** 第 `digit` 面朝前。 */
const face = (digit: number) => `rotateX(${(digit * STEP).toFixed(2)}deg)`;
const setMoving = (on: boolean) => { if (moving.value !== on) { moving.value = on; emit('moving', on); } };
const clear = () => { for (const one of rolling) one.cancel(); rolling = []; looping = false; };
const digitsOf = (age: number) => reelDigits(age * 10);

/** 直接摆好。`null` 停在「–」。 */
const still = async (age: number | null) => {
  run += 1;
  clear();
  dash.value = age === null;
  shown.value = age === null ? [0] : digitsOf(age);
  await nextTick();
  setMoving(false);
};
/** 此刻每只鼓朝前的是哪个数（转到一半带小数）。 */
const current = (): (number | null)[] => {
  if (dash.value && !rolling.length) return [null];
  return rolling.length ? drums().map((drum) => { const { m22, m23 } = new DOMMatrixReadOnly(getComputedStyle(drum).transform); return (Math.atan2(m23, m22) * 180 / Math.PI / STEP + 10) % 10; }) : [...shown.value];
};

/** 从此刻的画面转到 `age`；`power` 0–1，越大转得越快。中途被别的动作接手时返回 false。 */
const play = async (age: number, power = 0): Promise<boolean> => {
  if (lessMotion()) { await still(age); return true; }
  const mine = ++run;
  const from = current();
  setMoving(true);
  const digits = digitsOf(age);
  const starts = digits.map((digit, index) => reelStart(from[index] ?? null, digit, 1 + Math.round(power * 4)));
  clear();
  shown.value = digits;
  dash.value = false;
  await nextTick();
  if (mine !== run) return false;
  await Promise.all(drums().map((drum, index) => {
    const animation = exemptFromSettle(drum.animate([{ transform: face(starts[index]!) }, { transform: face(digits[index]!) }], { duration: (FIRST_MS + index * EACH_MS) * (1 + power * 0.7), easing: 'cubic-bezier(.3, .08, .12, 1)' }));
    rolling.push(animation);
    return animation.finished.catch(() => undefined);
  }));
  if (mine !== run) return false;
  await still(age);
  return true;
};
/** 同步要多久就空转多久；下一次 play 从此刻的位置接着转。 */
const spin = async () => {
  if (lessMotion()) return;
  const mine = ++run;
  setMoving(true);
  const from = current();
  while (from.length < 3) from.push(0);
  clear();
  shown.value = from.map((digit) => Math.round(digit ?? 0) % 10);
  dash.value = false;
  await nextTick();
  if (mine !== run) return;
  looping = true;
  drums().forEach((drum, index) => {
    const start = 10 + (from[index] ?? 0);
    rolling.push(exemptFromSettle(drum.animate([{ transform: face(start) }, { transform: face(start - 10) }], { duration: 1100 + index * 140, iterations: Infinity })));
  });
};
const skip = () => {
  if (!moving.value || looping) return false;
  for (const one of rolling) hurryAnimation(one, 140);
  return true;
};
defineExpose({ still, play, spin, skip });

const dropEscape = onMotionEscape(() => !document.querySelector('[data-modal-dialog]') && skip());
onBeforeUnmount(() => { run += 1; clear(); dropEscape(); });
</script>

<template>
  <span ref="root" :class="['age-reels', { blank: dash }]" aria-hidden="true">
    <template v-for="(digit, index) in shown" :key="index">
      <span v-if="shown.length > 1 && index === shown.length - 1" class="point"><slot name="point" :comma="point !== '.'">{{ point }}</slot></span>
      <span class="reel"><span class="hold">0</span><span class="drum" :style="{ transform: face(digit) }"><b v-for="n in 10" :key="n" :style="{ '--n': n - 1 }">{{ dash && n === 1 ? '–' : n - 1 }}</b></span></span>
    </template>
  </span>
</template>

<style scoped>
/* 十面的鼓，半径 = 一面的高 ÷ 2 ÷ tan18°。整只往后推一个半径，朝前那一面正好落在屏幕平面上，字不发虚。 */
.age-reels { --h: 1.02em; --r: calc(var(--h) * 1.5388); display: inline-flex; align-items: baseline; gap: .035em; font-family: var(--font-num); font-variant-numeric: tabular-nums; line-height: 1; letter-spacing: 0; user-select: none; }
/* 一格是一扇窗：上下暗、中间亮，和转过去的那几面一起读成圆柱。 */
.reel { position: relative; width: .7em; height: 1.5em; overflow: hidden; border-radius: .16em; background: linear-gradient(180deg, color-mix(in srgb, var(--ink) 15%, transparent), color-mix(in srgb, var(--ink) 4%, transparent) 30%, color-mix(in srgb, var(--ink) 3%, transparent) 70%, color-mix(in srgb, var(--ink) 15%, transparent)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 8%, transparent), inset 0 .09em .14em -.05em rgb(0 0 0 / .4), inset 0 -.09em .14em -.05em rgb(0 0 0 / .32); perspective: 4.4em; }
.reel::after { position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(180deg, var(--mat-card-solid) 0, transparent 30%, transparent 70%, var(--mat-card-solid) 100%); opacity: .8; content: ''; }
.hold { display: block; height: 1.5em; line-height: 1.5em; visibility: hidden; }
.drum { position: absolute; top: calc(50% - var(--h) / 2); left: 0; width: 100%; height: var(--h); transform-style: preserve-3d; transform-origin: 50% 50% calc(var(--r) * -1); }
b { position: absolute; inset: 0; font-weight: inherit; line-height: var(--h); text-align: center; backface-visibility: hidden; transform: rotateX(calc(var(--n) * -36deg)); transform-origin: 50% 50% calc(var(--r) * -1); }
.point { position: relative; align-self: stretch; width: .4em; }
.blank b:not(:first-child) { visibility: hidden; }
</style>

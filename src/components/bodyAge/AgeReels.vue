<script setup lang="ts">
/**
 * 估算年龄的大数字。一位一条竖带子，滚一圈多（拉杆拉得远就多滚几圈）停在真实的数上；只动 transform，停下后每条带子只剩一个数字。
 * 滚的时候再点一下或按 Esc 直接落定。
 */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { exemptFromSettle, hurryAnimation, onMotionEscape } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import { formatNumber } from '../../lib/format';
import { reelDigits, reelPath } from './reel';

const emit = defineEmits<{ moving: [moving: boolean] }>();
const FIRST_MS = paced(900);
const EACH_MS = paced(260);

type Row = number | null;
const root = ref<HTMLElement | null>(null);
const strips = ref<Row[][]>([[null]]);
/** 小数点怎么写跟着语言走。 */
const point = computed(() => formatNumber(0.5, { minimumFractionDigits: 1 }).replace(/[\p{Nd}]/gu, ''));
const moving = ref(false);
let shown: Row[] = [null];
let run = 0;
let rolling: Animation[] = [];
let looping = false;

const reels = () => [...(root.value?.querySelectorAll<HTMLElement>('.strip') ?? [])];
const rowHeight = () => root.value?.querySelector<HTMLElement>('.reel')?.offsetHeight ?? 0;
const at = (row: number) => `translateY(${(-row * rowHeight()).toFixed(2)}px)`;
const setMoving = (on: boolean) => { if (moving.value !== on) { moving.value = on; emit('moving', on); } };
const clear = () => { for (const one of rolling) one.cancel(); rolling = []; looping = false; };
const digitsOf = (age: number) => reelDigits(age * 10);

/** 直接摆好。`null` 停在「–」。 */
const still = async (age: number | null) => {
  run += 1;
  clear();
  shown = age === null ? [null] : digitsOf(age);
  strips.value = shown.map((digit) => [digit]);
  await nextTick();
  setMoving(false);
};
/** 此刻每一位滚到了哪个数（带小数）；停着就是停着的那个。带子上第 n 行是「落点 + n」，空转的带子落点是 0。 */
const current = (): Row[] => (rolling.length ? reels().map((strip, index) => (looping ? 0 : shown[index] ?? 0) - new DOMMatrixReadOnly(getComputedStyle(strip).transform).m42 / Math.max(1, rowHeight())) : [...shown]);

/** 从此刻的画面滚到 `age`；`power` 0–1，越大转得越快。中途被别的动作接手时返回 false。 */
const play = async (age: number, power = 0): Promise<boolean> => {
  if (lessMotion()) { await still(age); return true; }
  const mine = ++run;
  const from = current();
  setMoving(true);
  shown = digitsOf(age);
  const paths = shown.map((digit, index) => reelPath(from[index] ?? null, digit!, 1 + Math.round(power * 4)));
  clear();
  strips.value = paths.map((path) => path.rows);
  await nextTick();
  if (mine !== run) return false;
  await Promise.all(reels().map((strip, index) => {
    const animation = exemptFromSettle(strip.animate([{ transform: at(paths[index]!.start) }, { transform: at(0) }], { duration: (FIRST_MS + index * EACH_MS) * (1 + power * 0.7), easing: 'cubic-bezier(.3, .08, .12, 1)' }));
    rolling.push(animation);
    return animation.finished.catch(() => undefined);
  }));
  if (mine !== run) return false;
  await still(age);
  return true;
};
/** 同步要多久就空转多久；下一次 play 从此刻的位置接着滚。 */
const spin = async () => {
  if (lessMotion()) return;
  const mine = ++run;
  setMoving(true);
  const from = current();
  if (from.length < 3) while (from.length < 3) from.push(null);
  clear();
  strips.value = from.map(() => Array.from({ length: 21 }, (_, row) => row % 10));
  await nextTick();
  if (mine !== run) return;
  looping = true;
  reels().forEach((strip, index) => {
    const start = 10 + (from[index] ?? 0) % 10;
    rolling.push(exemptFromSettle(strip.animate([{ transform: at(start) }, { transform: at(start - 10) }], { duration: 1100 + index * 140, iterations: Infinity })));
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
  <span ref="root" class="age-reels" aria-hidden="true">
    <template v-for="(rows, index) in strips" :key="index">
      <span v-if="strips.length > 1 && index === strips.length - 1" class="point">{{ point }}</span>
      <span class="reel"><span class="strip"><b v-for="(digit, row) in rows" :key="row">{{ digit ?? '–' }}</b></span></span>
    </template>
  </span>
</template>

<style scoped>
.age-reels { display: inline-flex; font-family: var(--font-num); font-variant-numeric: tabular-nums; line-height: 1.12; letter-spacing: -.01em; user-select: none; }
.reel { height: 1.12em; overflow: hidden; }
.strip, b { display: block; }
b { height: 1.12em; font-weight: inherit; text-align: center; }
</style>

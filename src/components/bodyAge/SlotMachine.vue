<script setup lang="ts">
/**
 * 身体年龄的老虎机：两个数字滚轮、右边一根能拖能点的拉杆、顶上六盏灯。
 *
 * 拉下去：滚轮先后减速停在估算年龄上，六盏灯挨个亮，然后告诉外面放完了。放着的时候再点一下或按 Esc 直接落定。
 * 停下以后什么都不动。数字永远是传进来的那个，滚的过程只是过程。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import { exemptFromSettle, hurryAnimation, onMotionEscape } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import FactorIcon from './FactorIcon.vue';
import { FACTORS, faceVars, MACHINE } from './factorColors';
import { reelDigits, restRow, spinRows, stripOf } from './reel';

const props = defineProps<{ report: BodyAgeReport | null; label: string; pullLabel: string; plate: string; /** 现在拉有没有用。 */ live: boolean }>();
const emit = defineEmits<{ pull: []; pick: [factor: AgeFactor]; light: [factor: AgeFactor | null]; moving: [moving: boolean] }>();

const ROW = 128;
const FIRST_MS = paced(1250);
const EACH_MS = paced(520);
const LAMP_MS = paced(130);

const root = ref<HTMLElement | null>(null);
const mark = ref('–');
const count = ref(2);
const lamps = ref<ReadonlySet<AgeFactor>>(new Set());
const moving = ref(false);
const vars = computed(() => ({ ...MACHINE, ...faceVars(props.report), '--row': `${ROW}px` }));
const counted = computed(() => FACTORS.filter((factor) => props.report?.factors.find((one) => one.factor === factor)?.status === 'counted'));
const strip = computed(() => stripOf(mark.value));

const strips = () => [...(root.value?.querySelectorAll<HTMLElement>('.strip') ?? [])];
const at = (row: number) => `translateY(${-row * ROW}px)`;
const rowOf = (el: HTMLElement) => -new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 / ROW;
let run = 0;
let quick = false;
let rolling: Animation[] = [];
let pause: { timer: number; done: () => void } | null = null;
const setMoving = (on: boolean) => { if (moving.value !== on) { moving.value = on; emit('moving', on); } };
const place = (el: HTMLElement, row: number) => { el.style.transform = at(row); };
const clear = () => { for (const one of rolling) one.cancel(); rolling = []; };
const roll = (el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => {
  const animation = exemptFromSettle(el.animate(frames, options));
  rolling.push(animation);
  return animation;
};
const wait = (ms: number) => new Promise<void>((done) => { pause = { done, timer: window.setTimeout(done, quick ? 0 : ms) }; });

/** 直接摆好。`null` 停在 `sign` 上。 */
const still = async (age: number | null, sign: '?' | '–' = '–') => {
  run += 1;
  clear();
  const digits = age === null ? [null, null] : reelDigits(age);
  if (age === null) mark.value = sign;
  count.value = digits.length;
  await nextTick();
  strips().forEach((el, index) => place(el, restRow(digits[index] ?? null)));
  lamps.value = new Set(age === null ? [] : counted.value);
  emit('light', null);
  setMoving(false);
};

/** 滚到这个年龄，再把灯点亮。返回 false = 被下一次动作接手了。 */
const play = async (age: number): Promise<boolean> => {
  if (lessMotion()) { await still(age); return true; }
  const mine = ++run;
  quick = false;
  setMoving(true);
  lamps.value = new Set();
  const digits = reelDigits(age);
  count.value = digits.length;
  await nextTick();
  if (mine !== run) return false;
  const running = rolling.length > 0;
  const from = strips().map(rowOf);
  clear();
  await Promise.all(strips().map((el, index) => {
    const { start, end } = spinRows(from[index]!, digits[index]!);
    place(el, end);
    // 起步慢、收尾长；最后多滚过去一点点再弹回来，像真的卡进槽里。
    return roll(el, [
      { transform: at(start), easing: running ? 'cubic-bezier(.2, .5, .25, 1)' : 'cubic-bezier(.36, .06, .22, 1)' },
      { transform: at(end - 0.14), offset: 0.9, easing: 'cubic-bezier(.4, 0, .4, 1)' },
      { transform: at(end) },
    ], { duration: FIRST_MS + index * EACH_MS }).finished.catch(() => undefined);
  }));
  if (mine !== run) return false;
  rolling = [];
  for (const factor of counted.value) {
    lamps.value = new Set([...lamps.value, factor]);
    emit('light', factor);
    await wait(LAMP_MS);
    if (mine !== run) return false;
  }
  emit('light', null);
  setMoving(false);
  return true;
};

/** 同步要多久就空转多久；下一次 play 从此刻的位置接着滚。 */
const spin = async () => {
  if (lessMotion()) return;
  const mine = ++run;
  setMoving(true);
  lamps.value = new Set();
  const from = strips().map(rowOf);
  clear();
  strips().forEach((el, index) => {
    const start = spinRows(from[index]!, 0).start;
    const middle = start - 10;
    place(el, middle);
    void roll(el, [{ transform: at(start) }, { transform: at(middle) }], { duration: 620, easing: 'cubic-bezier(.5, 0, .8, .7)' }).finished.then(() => {
      if (mine === run) roll(el, [{ transform: at(middle) }, { transform: at(middle - 10) }], { duration: 420, iterations: Infinity });
    }, () => undefined);
  });
};
const skip = () => {
  if (!moving.value) return false;
  quick = true;
  for (const one of rolling) if (one.effect?.getComputedTiming().iterations === 1) hurryAnimation(one, 160);
  if (pause) { window.clearTimeout(pause.timer); pause.done(); }
  return true;
};
defineExpose({ still, play, spin });

/* ---------- 拉杆：一个 0–1 的行程，杆子按投影缩短、翻到下面 ---------- */
const REACH = 118;
const arm = ref<HTMLElement | null>(null);
const ball = ref<HTMLElement | null>(null);
let travel = 0;
let frame = 0;
const setTravel = (value: number) => {
  travel = value;
  const turn = Math.cos(value * Math.PI * 0.72);
  if (arm.value) arm.value.style.transform = `scaleY(${turn.toFixed(4)})`;
  if (ball.value) ball.value.style.transform = `translateY(${((1 - turn) * REACH).toFixed(2)}px) scale(${(1 + Math.sin(value * Math.PI * 0.72) * 0.12).toFixed(4)})`;
};
const moveTo = (to: number, ms: number, ease: (x: number) => number) => new Promise<void>((done) => {
  cancelAnimationFrame(frame);
  if (lessMotion()) { setTravel(to); done(); return; }
  const from = travel;
  const began = performance.now();
  const step = (now: number) => {
    const x = Math.min(1, Math.max(0, (now - began) / ms));
    setTravel(from + (to - from) * ease(x));
    if (x < 1) frame = requestAnimationFrame(step); else done();
  };
  frame = requestAnimationFrame(step);
});
const smooth = (x: number) => x * x * (3 - 2 * x);
/** 弹回去：过头一点点再停。 */
const back = (x: number) => 1 - Math.exp(-6 * x) * Math.cos(7.2 * x) * (1 - x);
const letGo = () => moveTo(0, paced(560), back);
const pullDown = async () => {
  await moveTo(1, paced(230) * (1 - travel), smooth);
  if (props.live) emit('pull');
  void letGo();
};
let grip: { id: number; y: number; from: number; moved: boolean } | null = null;
let dragged = false;
const down = (event: PointerEvent) => {
  if (event.button !== 0) return;
  cancelAnimationFrame(frame);
  grip = { id: event.pointerId, y: event.clientY, from: travel, moved: false };
  dragged = false;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};
const drag = (event: PointerEvent) => {
  if (!grip || grip.id !== event.pointerId) return;
  const dy = event.clientY - grip.y;
  if (!grip.moved && Math.abs(dy) < 4) return;
  grip.moved = true;
  dragged = true;
  setTravel(Math.min(1, Math.max(0, grip.from + dy / 170)));
};
const drop = (event: PointerEvent) => {
  if (!grip || grip.id !== event.pointerId) return;
  const { moved } = grip;
  grip = null;
  if (!moved) { if (event.type !== 'pointerup') void letGo(); return; }
  if (travel > 0.55 && event.type === 'pointerup') void pullDown(); else void letGo();
};
/** 点一下和回车都是拉到底；刚拖完的那次 click 不算。 */
const press = () => { if (dragged) { dragged = false; return; } if (!skip()) void pullDown(); };

onMounted(() => setTravel(0));
const dropEscape = onMotionEscape(() => !document.querySelector('[data-modal-dialog]') && skip());
onBeforeUnmount(() => {
  run += 1;
  clear();
  dropEscape();
  cancelAnimationFrame(frame);
  if (pause) window.clearTimeout(pause.timer);
});
</script>

<template>
  <div class="slot-stage">
    <div ref="root" class="machine" :style="vars">
      <button type="button" class="lever" :aria-label="pullLabel" :title="pullLabel" @click="press" @pointerdown="down" @pointermove="drag" @pointerup="drop" @pointercancel="drop">
        <i ref="arm" class="arm" /><i class="hub" /><i ref="ball" class="ball" />
      </button>
      <div class="crown">
        <button v-for="factor in FACTORS" :key="factor" type="button" tabindex="-1" aria-hidden="true" :class="['lamp', { on: lamps.has(factor) }]" :style="{ '--c': `var(--face-${factor})` }" @click="emit('pick', factor)">
          <FactorIcon :factor="factor" :size="18" />
        </button>
      </div>
      <div class="cabinet" @click="skip">
        <div class="frame" role="img" :aria-label="label">
          <div v-for="reel in count" :key="reel" class="reel"><div class="strip"><span v-for="(char, row) in strip" :key="row">{{ char }}</span></div></div>
          <i class="line" aria-hidden="true" />
        </div>
        <p class="plate" aria-hidden="true">{{ plate }}</p>
      </div>
      <i class="foot" />
    </div>
  </div>
</template>

<style scoped>
.slot-stage { display: grid; justify-items: center; container-type: inline-size; user-select: none; }
.machine { position: relative; width: 326px; margin-right: 58px; padding-top: 40px; }
@container (max-width: 400px) { .machine { zoom: .78; } }
button { padding: 0; border: 0; background: none; color: inherit; cursor: pointer; }

.crown { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 8px; width: 276px; height: 58px; margin: 0 auto -10px; border-radius: 26px 26px 8px 8px; background: linear-gradient(var(--body), var(--body-low)); box-shadow: inset 0 2px 0 var(--body-top); }
.crown::before { content: ''; position: absolute; top: -24px; left: 50%; width: 120px; height: 34px; margin-left: -60px; border-radius: 60px 60px 0 0; background: var(--body); box-shadow: inset 0 2px 0 var(--body-top); z-index: -1; }
.lamp { position: relative; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--well); color: color-mix(in srgb, var(--trim) 46%, var(--well)); }
.lamp::before { content: ''; position: absolute; inset: 0; border-radius: inherit; background: radial-gradient(circle at 38% 30%, color-mix(in srgb, var(--c) 55%, white), var(--c) 62%); box-shadow: 0 0 14px color-mix(in srgb, var(--c) 70%, transparent); opacity: 0; transition: opacity 260ms var(--ease-leave); }
.lamp.on::before { opacity: 1; }
.lamp > * { position: relative; transition: color 260ms var(--ease-leave); }
.lamp.on { color: white; }

.cabinet { position: relative; padding: 24px 24px 14px; border-radius: 30px 30px 20px 20px; background: linear-gradient(var(--body-top), var(--body) 24%, var(--body-low)); box-shadow: inset 0 2px 0 color-mix(in srgb, white 34%, transparent), inset 0 -10px 18px -10px color-mix(in srgb, black 40%, transparent); }
.frame { position: relative; display: flex; gap: 8px; padding: 10px; border-radius: 22px; background: var(--well); box-shadow: 0 0 0 7px var(--trim), 0 9px 0 5px var(--trim-low); }
.reel { position: relative; flex: 1; height: 168px; overflow: hidden; border-radius: 13px; background: var(--drum); }
/* 圆筒的明暗：上下暗、中间亮。 */
.reel::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(color-mix(in srgb, var(--well) 48%, transparent), transparent 26%, transparent 74%, color-mix(in srgb, var(--well) 48%, transparent)); }
.strip { position: absolute; top: calc((168px - var(--row)) / 2); right: 0; left: 0; will-change: transform; }
.strip span { display: grid; place-items: center; height: var(--row); color: var(--drum-ink); font: 800 116px/1 var(--font-sans); font-variant-numeric: tabular-nums; letter-spacing: -.03em; }
.line { position: absolute; top: 50%; right: -4px; left: -4px; height: 0; }
.line::before, .line::after { content: ''; position: absolute; top: -8px; border: 8px solid transparent; }
.line::before { left: 0; border-left-color: var(--ball); }
.line::after { right: 0; border-right-color: var(--ball); }
.plate { width: fit-content; max-width: 100%; margin: 24px auto 0; padding: 5px 18px; border-radius: 999px; background: var(--trim); color: var(--drum-ink); font-size: var(--fs-sm); font-weight: 700; line-height: 1.35; text-align: center; }
.foot { display: block; width: calc(100% + 26px); height: 22px; margin-left: -13px; border-radius: 9px 9px 14px 14px; background: linear-gradient(var(--body), var(--body-low)); box-shadow: inset 0 2px 0 var(--body-top), 0 18px 26px -14px color-mix(in srgb, black 60%, transparent); }

/* 拉杆：杆子从轴心往上立着，球在顶上。 */
.lever { position: absolute; top: 78px; right: -62px; width: 66px; height: 270px; cursor: grab; touch-action: none; }
.lever:active { cursor: grabbing; }
.lever:focus-visible { outline: 2px solid var(--focus); outline-offset: 4px; border-radius: 20px; }
.hub { position: absolute; top: 126px; left: -4px; width: 46px; height: 46px; border-radius: 6px 23px 23px 6px; background: radial-gradient(circle at 60% 36%, var(--metal), var(--metal-low)); box-shadow: 0 6px 12px -6px color-mix(in srgb, black 60%, transparent); }
.arm { position: absolute; top: 30px; left: 25px; width: 13px; height: 118px; border-radius: 7px; background: linear-gradient(90deg, var(--metal-low), var(--metal) 38%, var(--metal-low)); transform-origin: 50% 100%; }
.ball { position: absolute; top: 4px; left: 6px; width: 52px; height: 52px; border-radius: 50%; background: radial-gradient(circle at 36% 30%, color-mix(in srgb, var(--ball) 30%, white), var(--ball) 42%, var(--ball-low)); box-shadow: 0 10px 16px -8px color-mix(in srgb, black 60%, transparent); }
</style>

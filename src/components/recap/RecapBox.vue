<script setup lang="ts">
/* 看完退出时接牌的信匣盒子：底下升起来、掀盖、接住一叠牌、合上，再说一句收好了。
   盒身分前后两层，牌从中间落下去，就真的是「掉进盒子里」。页面把牌那一层夹在两层之间（z-index 1）。 */
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import RecapBack from './RecapBack.vue';
import { lessMotion } from '../../lib/motion/lessMotion';
import { SPRINGS, springCurve } from '../../lib/motion/cards';
import { OPEN_EASE, paced } from '../../lib/motion/timing';
import { BOX_LOOK, lookVars } from '../../lib/recap/palette';

defineProps<{ /** 扣着的牌有多宽；盒子按它定大小。 */ card: number; /** 牌叠中心在页面里的高度。 */ center: number; note: string }>();
const inner = ref<HTMLElement | null>(null);
const front = ref<HTMLElement | null>(null);
const lid = ref<HTMLElement | null>(null);
/** 牌进去了、盖上了：这时才说话。 */
const closed = ref(false);

/** 盖子的合页在盒子后沿：往后掀起来立着，牌从它前面落进盒口。 */
const LID_SHUT = 'translateY(0%) perspective(520px) rotateX(0deg)';
const LID_OPEN = 'translateY(88%) perspective(520px) rotateX(128deg)';

/** 接住 `pack` 这一叠。返回 false = 半路被取消（离开了页面）。 */
const collect = async (pack: HTMLElement, card: number, track: (animation: Animation) => void): Promise<boolean> => {
  if (lessMotion() || !inner.value || !front.value || !lid.value) { pack.style.visibility = 'hidden'; closed.value = true; return true; }
  const run = (el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const animation = el.animate(frames, { fill: 'both', ...options });
    track(animation);
    return animation.finished.then(() => true, () => false);
  };
  const pop = springCurve(SPRINGS.pop);
  const settle = springCurve(SPRINGS.settle);
  const rise = [{ transform: 'translateY(70%)', opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }];
  for (const el of [inner.value, front.value]) void run(el, rise, { delay: paced(180), duration: paced(440), easing: OPEN_EASE });
  void run(lid.value, [{ transform: LID_SHUT }, { transform: LID_OPEN }], { delay: paced(420), duration: pop.duration, easing: pop.easing });
  // 先提起来、缩小，悬半拍，再掉进盒口。
  const hover = { transform: `translateY(${-card * 0.3}px) scale(.46)` };
  const landed = await run(pack, [
    { transform: 'none', easing: 'cubic-bezier(.3, .1, .2, 1)' },
    { ...hover, offset: 0.55, easing: 'linear' },
    { ...hover, offset: 0.66, easing: 'cubic-bezier(.6, 0, .9, .6)' },
    { transform: `translateY(${card * 0.5}px) scale(.4)` },
  ], { delay: paced(60), duration: paced(860) });
  if (!landed) return false;
  pack.style.visibility = 'hidden';
  // 落底那一下盒子沉一沉，盖子跟着合上。
  for (const el of [inner.value, front.value]) void run(el, [{ transform: 'none' }, { transform: 'translateY(4%) scale(1.03, .95)', offset: 0.3 }, { transform: 'none' }], { duration: paced(300), easing: 'ease-out' });
  const shut = await run(lid.value, [{ transform: LID_OPEN }, { transform: LID_SHUT }], { duration: settle.duration, easing: settle.easing });
  closed.value = shut;
  return shut;
};
defineExpose({ collect });
</script>

<template>
  <div class="keep" :style="{ ...lookVars(BOX_LOOK), '--box': `${card * .66}px`, top: `${center + card * .5}px` }">
    <span ref="inner" class="inner" aria-hidden="true"><span ref="lid" class="lid" /></span>
  </div>
  <div class="keep above" :style="{ ...lookVars(BOX_LOOK), '--box': `${card * .66}px`, top: `${center + card * .5}px` }">
    <span ref="front" class="front" aria-hidden="true">
      <span class="body"><RecapBack :look="BOX_LOOK" /></span>
    </span>
    <p :class="['note', { on: closed }]" role="status"><RouterLink v-if="closed" to="/letters">{{ note }}</RouterLink></p>
  </div>
</template>

<style scoped>
.keep { position: absolute; z-index: 0; left: 50%; width: var(--box); height: calc(var(--box) * .85); translate: -50% -50%; }
.keep.above { z-index: 2; }
.inner, .front { position: absolute; inset: 0; transform-origin: 50% 100%; }
.inner { bottom: 40%; border-radius: 10px 10px 0 0; background: color-mix(in srgb, var(--card-bg) 42%, #000); }
.body { position: absolute; inset: 0; overflow: hidden; border-radius: 8px 8px 16px 16px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--card-ink) 16%, transparent), 0 24px 44px -18px rgba(0, 0, 0, .7); }
.lid { position: absolute; top: -22%; left: -3%; width: 106%; height: 26%; border-radius: 9px 9px 3px 3px; background: linear-gradient(color-mix(in srgb, var(--card-bg) 76%, var(--card-ink)), color-mix(in srgb, var(--card-bg) 88%, var(--card-ink))); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--card-ink) 18%, transparent); transform-origin: 50% 0; }
.note { position: absolute; top: calc(100% + 20px); left: 50%; width: max-content; max-width: 86vw; margin: 0; translate: -50% 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; text-align: center; opacity: 0; transform: translateY(8px); transition: opacity 260ms ease, transform 420ms var(--ease-out); }
.note.on { opacity: 1; transform: none; }
.note a { color: inherit; text-decoration-color: var(--muted); text-underline-offset: 4px; }
@media (prefers-reduced-motion: reduce) { .note { transition: none; } }
</style>

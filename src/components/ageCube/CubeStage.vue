<script setup lang="ts">
/**
 * 大魔方的舞台：27 个方块画在这里，怎么动在 cubeStage.ts。拖着转，点一面告诉外面选了哪一面；
 * 动画放着的时候点一下或按 Esc，直接落到结果。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import { resolvedTheme } from '../../composables/useTheme';
import { lessMotion } from '../../lib/motion/lessMotion';
import FactorIcon from './FactorIcon.vue';
import { faceVars } from './cubeColors';
import { FACES, HOMES, dot } from './cubeMath';
import { CubeStage, type StagePose } from './cubeStage';

const props = defineProps<{ report: BodyAgeReport | null; label: string }>();
const emit = defineEmits<{ pick: [factor: AgeFactor]; light: [factor: AgeFactor | null]; pose: [pose: StagePose] }>();

const root = ref<HTMLElement | null>(null);
const lit = ref<AgeFactor | null>(null);
const pose = ref<StagePose>('cube');
let stage: CubeStage | null = null;
const vars = computed(() => faceVars(props.report));
const cubies = HOMES.map((home, index) => ({
  key: index,
  faces: FACES.map((face) => ({ css: face.css, factor: dot(home, face.normal) === 1 ? face.factor : null, center: home.filter(Boolean).length === 1 })),
}));

const settle = () => { if (stage && pose.value !== stage.pose) { pose.value = stage.pose; emit('pose', stage.pose); } };
/** 做一段动作，前后都告诉外面现在是什么样子。 */
const run = async (action: () => Promise<boolean | void>) => {
  const running = action();
  settle();
  const done = await running;
  settle();
  return done !== false;
};
const still = (age: number | null) => { if (age === null) stage?.showCube(); else stage?.showNumber(age); settle(); };

defineExpose({
  /** 直接摆好：有数字就是数字，没有就是魔方。 */
  still,
  /** 拧 → 炸开 → 数字。 */
  play: (age: number, quick = false) => {
    if (lessMotion()) { still(age); return Promise.resolve(true); }
    return run(() => stage!.play(age, quick));
  },
  toCube: () => { if (lessMotion()) { still(null); return Promise.resolve(true); } return run(() => stage!.toCube()); },
  spin: () => { if (!lessMotion()) void run(() => stage!.spin()); },
  look: (factor: AgeFactor) => stage?.look(factor, lessMotion()),
});

onMounted(() => {
  const el = root.value!;
  const one = (selector: string) => el.querySelector<HTMLElement>(selector)!;
  stage = new CubeStage({
    world: one('.world'), shadow: one('.floor'), glow: one('.glow'),
    cubies: [...el.querySelectorAll<HTMLElement>('.cubie')].map((node) => ({ el: node, shades: [...node.querySelectorAll<HTMLElement>('.shade')] })),
  }, {
    counted: (factor) => props.report?.factors.find((row) => row.factor === factor)?.status === 'counted',
    shade: () => (resolvedTheme.value === 'light' ? 0.34 : 0.55),
    onFactor: (factor) => { lit.value = factor; emit('light', factor); },
  });
});
onBeforeUnmount(() => stage?.dispose());
watch(resolvedTheme, () => stage?.repaint());

/* ---------- 手 ---------- */
let gesture: { id: number; x: number; y: number; at: number; vx: number; vy: number; moved: boolean; factor: AgeFactor | null } | null = null;
const dragging = ref(false);
const down = (event: PointerEvent) => {
  if (event.button !== 0 || !stage) return;
  if (stage.pose === 'moving') { stage.skip(); return; }
  const factor = (event.target as Element).closest<HTMLElement>('[data-factor]')?.dataset.factor as AgeFactor | undefined;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, vx: 0, vy: 0, moved: false, factor: factor ?? null };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  const [dx, dy] = [event.clientX - gesture.x, event.clientY - gesture.y];
  if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
  const ms = Math.max(1, event.timeStamp - gesture.at);
  Object.assign(gesture, { moved: true, x: event.clientX, y: event.clientY, at: event.timeStamp, vx: dx / ms, vy: dy / ms });
  dragging.value = true;
  stage?.drag(dx, dy);
};
const up = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  const done = gesture;
  gesture = null;
  dragging.value = false;
  if (done.moved) {
    const paused = event.timeStamp - done.at > 90;
    stage?.release(paused ? 0 : done.vx, paused ? 0 : done.vy);
  } else if (done.factor && event.type === 'pointerup') emit('pick', done.factor);
};
/* 抢在「Esc 返回上一页」前面：动画放着时 Esc 只是跳过。 */
const onKey = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || stage?.pose !== 'moving') return;
  if (document.querySelector('[data-modal-dialog]')) return;
  event.preventDefault();
  event.stopPropagation();
  stage.skip();
};
onMounted(() => window.addEventListener('keydown', onKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <div
    ref="root" :class="['cube-stage', `is-${pose}`, { 'is-dragging': dragging }]" :style="vars" role="img" :aria-label="label"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up"
  >
    <i class="glow" /><i class="floor" />
    <div class="lens">
      <div class="world">
        <div v-for="cubie in cubies" :key="cubie.key" class="cubie">
          <div
            v-for="(face, at) in cubie.faces" :key="at" class="face" :data-factor="face.factor ?? undefined"
            :style="{ transform: `${face.css} translateZ(29px)` }"
          >
            <span v-if="face.factor" :class="['sticker', { 'is-lit': lit === face.factor }]" :style="{ '--c': `var(--face-${face.factor})` }">
              <FactorIcon v-if="face.center" class="mark" :factor="face.factor" :size="24" />
            </span>
            <i class="shade" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cube-stage { position: relative; height: 350px; cursor: grab; touch-action: none; user-select: none; container-type: inline-size; }
.cube-stage.is-dragging { cursor: grabbing; }
.cube-stage.is-moving { cursor: pointer; }
/* 窄的时候整个舞台等比缩小：两位数字宽 405px，再留出炸开的余地。 */
.lens { position: absolute; top: 47%; left: 50%; perspective: 1000px; transform-style: flat; }
@container (max-width: 440px) { .lens { transform: scale(.82); } }
.world, .cubie { position: absolute; top: 0; left: 0; transform-style: preserve-3d; }
.is-moving .cubie { will-change: transform; }
.face { position: absolute; top: -29px; left: -29px; width: 58px; height: 58px; overflow: hidden; border-radius: 11px; background: var(--cube-body); backface-visibility: hidden; opacity: var(--fade, 1); }
.sticker { position: absolute; inset: 3px; display: grid; place-items: center; border-radius: 9px; background: linear-gradient(150deg, color-mix(in srgb, var(--c) 86%, var(--cube-shine)), var(--c) 55%); }
.sticker::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--cube-shine); opacity: 0; transition: opacity 260ms var(--ease-leave); }
.sticker.is-lit::after { opacity: .34; transition-duration: 120ms; }
.mark { color: var(--cube-shine); opacity: .92; transition: opacity 240ms var(--ease-leave); }
.is-number .mark, .is-moving .mark { opacity: 0; }
.shade { position: absolute; inset: 0; background: var(--cube-shadow); opacity: 0; }
.floor { position: absolute; top: calc(47% + 128px); left: 50%; width: 250px; height: 40px; margin-left: -125px; border-radius: 50%; background: radial-gradient(closest-side, color-mix(in srgb, var(--cube-shadow) 46%, transparent), transparent); pointer-events: none; }
/* 炸开那一下的光：一张预先画好的径向渐变，只改透明度和大小。 */
.glow { position: absolute; top: calc(47% - 190px); left: calc(50% - 190px); width: 380px; height: 380px; border-radius: 50%; background: radial-gradient(closest-side, color-mix(in srgb, var(--cube-shine) 70%, transparent), color-mix(in srgb, var(--accent) 26%, transparent) 45%, transparent); opacity: 0; pointer-events: none; }
.cube-stage { --cube-body: color-mix(in srgb, var(--ink) 12%, var(--surface)); --cube-shine: white; --cube-shadow: black; }
</style>

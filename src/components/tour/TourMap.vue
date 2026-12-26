<script setup lang="ts">
/* 新手引导的地图：十四章是一条路上的十四处。走过的那一处亮着（图有颜色、周围的山色变亮变暖、
   两头都走过的那段路变实），没走过的留在雾里，一眼看得出漏了哪里。点一处就进那一章。
   从沙盒走完回来时，新走过的那几处先是暗的，等卡片摊开再亮起来；亮的只动不透明度。
   底下是几层远山：每层山脊最清楚，往下化进雾里，颜色跟主题走。 */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import EnvelopeArt from '../letters/EnvelopeArt.vue';
import RecapBack from '../recap/RecapBack.vue';
import { lookOf } from '../../lib/recap/palette';
import { ALL_CHAPTERS, type TourChapterId } from '../../lib/tour/chapters';
import { keepMapLit, mapLit } from '../../lib/tour/sandbox';
import { BUNDLED_VERSION } from '../../services/updateNotice';
import { useTourText } from './tour.i18n';

const props = defineProps<{ seen: ReadonlySet<string> }>();
const emit = defineEmits<{ pick: [chapter: TourChapterId] }>();
const t = useTourText();

type Spot = readonly [number, number];
const ART: Partial<Record<TourChapterId, string>> = {
  intro: 'set-guide', home: 'set-data', diary: 'log-notebook', bodyAge: 'body-age', metric: 'data-heart-rate',
  workouts: 'sport-run-figure', sleep: 'night-moon', ai: 'set-ai', plan: 'log-week', journal: 'log-race',
  devices: 'state-watch', settings: 'set-advanced',
};
const CARDS = [lookOf('places'), lookOf('records'), lookOf('cover')];
/** 每一处在地图上的位置（百分比），顺序同 ALL_CHAPTERS。宽的走三道弯，窄的走五道。 */
const WIDE: readonly Spot[] = [
  [10, 15], [29, 20], [49, 13], [69, 20], [89, 15],
  [80, 47], [60, 50], [39, 46], [18, 50],
  [10, 80], [30, 84], [50, 78], [70, 84], [90, 79],
];
const NARROW: readonly Spot[] = [
  [18, 8], [50, 10], [82, 8], [82, 28], [50, 30], [18, 28], [18, 48], [50, 50], [82, 48],
  [82, 68], [50, 70], [18, 68], [32, 88], [68, 89],
];

/** 由远到近五层山脊（0–100 的坐标，横竖各自拉满）。 */
const RIDGES = [
  'M0 17C9 12 16 5 25 7S40 19 50 16 66 3 76 5 92 15 100 11',
  'M0 31C8 34 17 25 28 24S46 37 57 35 74 21 84 23 95 32 100 30',
  'M0 53C10 45 19 41 30 45S48 57 60 54 78 42 87 45 96 53 100 51',
  'M0 67C9 71 20 61 32 60S52 73 64 71 82 60 90 62 97 68 100 67',
  'M0 88C10 80 21 78 33 81S55 91 66 88 84 79 92 81 97 86 100 85',
];
const mist = `mist-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
const root = ref<HTMLElement | null>(null);
const narrow = ref(false);
const sizer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
  if (entry) narrow.value = entry.contentRect.width < 760;
});

/** 这会儿亮着的：先是上次来时就亮着的那些，稍后才补上新走过的。 */
const lit = ref(new Set([...mapLit()].filter((id) => props.seen.has(id))));
let timer = 0;
const light = () => { lit.value = new Set(props.seen); keepMapLit(props.seen); };
watch(() => props.seen, light);
onMounted(() => {
  if (root.value) sizer?.observe(root.value);
  timer = window.setTimeout(light, 700);
});
onBeforeUnmount(() => { sizer?.disconnect(); window.clearTimeout(timer); });

const stops = computed(() => ALL_CHAPTERS.map((id, index) => {
  const [x, y] = (narrow.value ? NARROW : WIDE)[index]!;
  return { id, x, y, art: ART[id], lit: lit.value.has(id), name: t.value.chapter[id] };
}));
/** 一段一段的弯路：每一段都经过两头的点，拐弯处顺着前后两点的方向。 */
const roads = computed(() => {
  const at = stops.value;
  return at.slice(1).map((to, index) => {
    const from = at[index]!;
    const before = at[index - 1] ?? from;
    const after = at[index + 2] ?? to;
    const c1 = [from.x + (to.x - before.x) / 6, from.y + (to.y - before.y) / 6];
    const c2 = [to.x - (after.x - from.x) / 6, to.y - (after.y - from.y) / 6];
    return { id: to.id, d: `M${from.x} ${from.y}C${c1.join(' ')} ${c2.join(' ')} ${to.x} ${to.y}`, lit: from.lit && to.lit };
  });
});
</script>

<template>
  <div ref="root" :class="['tour-map', { narrow }]">
    <svg class="hills" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient :id="mist" x1="0" y1="0" x2="0" y2="1"><stop class="crest" offset="0" /><stop class="foot" offset="1" /></linearGradient></defs>
      <path v-for="ridge in RIDGES" :key="ridge" :d="`${ridge}v26H0Z`" :fill="`url(#${mist})`" />
    </svg>
    <TransitionGroup name="glow">
      <span v-for="stop in stops.filter((one) => one.lit)" :key="stop.id" class="pool" :style="{ '--x': `${stop.x}%`, '--y': `${stop.y}%` }" aria-hidden="true" />
    </TransitionGroup>
    <svg class="roads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <template v-for="road in roads" :key="road.id">
        <path class="road" :d="road.d" />
        <Transition name="glow"><path v-if="road.lit" class="road walked" :d="road.d" /></Transition>
      </template>
    </svg>
    <ol class="stops">
      <li v-for="stop in stops" :key="stop.id" :style="{ left: `${stop.x}%`, top: `${stop.y}%` }">
        <button type="button" :class="['stop', { lit: stop.lit }]" :data-stop="stop.id" :aria-label="stop.lit ? `${stop.name}, ${t.seenMark}` : stop.name" @click="emit('pick', stop.id)">
          <span class="thing" aria-hidden="true">
            <template v-for="layer in (['dark', 'bright'] as const)" :key="layer">
              <Transition name="glow">
                <span v-if="layer === 'dark' || stop.lit" :class="['face', layer]">
                  <ObjectArt v-if="stop.art" :name="stop.art" :size="68" flat />
                  <span v-else-if="stop.id === 'recap'" class="fan"><i v-for="look in CARDS" :key="look.art"><RecapBack :look="look" /></i></span>
                  <span v-else class="mail"><EnvelopeArt :version="BUNDLED_VERSION" face="front" /></span>
                </span>
              </Transition>
            </template>
          </span>
          <span class="name">{{ stop.name }}</span>
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.tour-map { position: relative; isolation: isolate; height: 560px; overflow: hidden; border: 1px solid var(--line); border-radius: var(--radius-lg); background: color-mix(in srgb, var(--ink) 4%, transparent); }
.tour-map.narrow { height: 760px; }
.hills, .pool { position: absolute; inset: 0; width: 100%; height: 100%; }
.crest { stop-color: var(--ink); stop-opacity: .07; }
.foot { stop-color: var(--ink); stop-opacity: 0; }
/* 一处灯光：暖色慢慢淡出去，几处连着就是一片天光；底下的山脊透得出来。 */
.pool { background: radial-gradient(ellipse 210px 150px at var(--x) var(--y), color-mix(in srgb, var(--medal-gold) 15%, transparent), color-mix(in srgb, var(--medal-gold) 5%, transparent) 55%, transparent); }
.roads { position: absolute; inset: 0; width: 100%; height: 100%; }
.road { fill: none; stroke: color-mix(in srgb, var(--ink) 24%, transparent); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 1 9; vector-effect: non-scaling-stroke; }
.road.walked { stroke: var(--accent); stroke-dasharray: none; }
.stops { position: absolute; inset: 0; margin: 0; padding: 0; list-style: none; }
.stops li { position: absolute; width: 150px; margin: -44px 0 0 -75px; }
.narrow .stops li { width: 128px; margin-left: -64px; }
.stop { display: grid; justify-items: center; gap: 4px; width: 100%; padding: 6px 4px; border: 0; border-radius: 16px; background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); font-weight: 650; line-height: 1.3; cursor: pointer; transition: color 200ms ease, background-color 200ms ease; }
.stop.lit, .stop:hover { color: var(--ink); }
.stop:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.stop:active .thing { transform: scale(.95); }
.stop:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.thing { position: relative; display: block; width: 72px; height: 72px; transition: transform 160ms ease; }
.face { position: absolute; inset: 0; display: grid; place-items: center; }
.face.dark { filter: grayscale(1) brightness(.36); }
[data-theme='light'] .face.dark { filter: grayscale(1) contrast(.32) brightness(1.42); }
.fan { position: relative; display: block; width: 72px; height: 64px; }
.fan i { position: absolute; top: 3px; left: 16px; width: 40px; height: 56px; overflow: hidden; border-radius: 6px; }
.fan i:nth-child(1) { transform: translateX(-12px) rotate(-9deg); }
.fan i:nth-child(3) { transform: translateX(12px) rotate(9deg); }
/* 信封里的字和邮票按大尺寸排，整只缩小。 */
.mail { display: block; width: 74px; height: 46px; }
.mail > * { width: 480px; transform: scale(.154); transform-origin: 0 0; }
.glow-enter-active { transition: opacity 900ms ease; }
.glow-leave-active { transition: opacity 320ms ease; }
.glow-enter-from, .glow-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .glow-enter-active, .glow-leave-active, .thing { transition: none; } }
</style>

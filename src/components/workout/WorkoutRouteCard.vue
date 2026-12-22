<script setup lang="ts">
/*
 * 运动轨迹示意图（按配速上色）；没有轨迹就说没有，不画假的。几何计算在 lib/workoutRoute.ts。
 *
 * 「本地 | 地图」两档：默认本地画布，零外部请求。第一次切到地图先说清会向地图服务暴露
 * 运动地点，选「只这次」（只管这一页）或「一直开」（记住，以后打开详情直接是上次那一档）。
 * 地图组件异步加载，加载失败或瓦片一张都拉不下来就自动退回本地画布。
 *
 * 指着心率 / 配速 / 海拔 / 步频图的某一刻时，两档都在路线上标出那一刻在哪（useRouteCursor）。
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, ref } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import SegmentTrack, { type SegmentItem } from '../SegmentTrack.vue';
import { trackPointAt, type RouteCanvas } from '../../lib/workoutRoute';
import { routeCursor, setRouteCursor } from '../../composables/useRouteCursor';
import { workoutFocusSpan } from '../../composables/useWorkoutFocusSpan';
import { afterMotion } from '../../lib/motion/budget';
import { allowMapAlways, initialRouteMode, mapAlwaysAllowed, rememberRouteMode, type RouteViewMode } from '../../lib/mapTiles';
import { useMessages } from '../../i18n';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';

const props = defineProps<{
  canvas: RouteCanvas | null;
  /** 明细还没取到：没有轨迹的原因是这个，不是云端没有。 */
  notFetched?: boolean;
  /** 能不能当场从云端重取这一场。 */
  refetchable?: boolean;
  /** 「从云端重取」的状态，和来源信息卡共用一份。 */
  fit?: { busy: boolean; error: string | null };
}>();
const emit = defineEmits<{ refetch: [] }>();
const t = useMessages(workoutDetailMessages);

const mode = ref<RouteViewMode>(initialRouteMode());
const asking = ref(false);
const failed = ref(false);
/** 「重试地图」时换一个 key，让地图组件整个重来（新的计数、新的超时）。 */
const attempt = ref(0);
const consentPanel = ref<HTMLElement | null>(null);
let allowedThisPage = false;

/** 图表悬停那一刻在路线上的位置；没在指图表、或那一刻没有轨迹（暂停、丢信号）时为 null。 */
const cursorPoint = computed(() => (props.canvas ? trackPointAt(props.canvas.track, routeCursor.value) : null));
/** 分段/节奏条悬停或锁定时，把对应时间段的路线拼成一条高亮路径。 */
const focusPath = computed(() => {
  const span = workoutFocusSpan.value;
  const track = props.canvas?.track;
  if (!span || !track?.length) return '';
  let d = '';
  let drawing = false;
  for (const pt of track) {
    if (pt.t < span.start || pt.t > span.end || pt.paused) {
      drawing = false;
      continue;
    }
    if (!drawing || pt.connected === false) {
      d += `M${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      drawing = true;
    } else {
      d += `L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }
  }
  return d;
});
/* 地图等切页的形变落地再建：建图、量尺寸、画轨迹、解码瓦片都压在主线程上，飞到一半画面会停住。 */
const settled = ref(false);
afterMotion(() => { settled.value = true; });
onBeforeUnmount(() => setRouteCursor(null));

const fallBack = () => {
  mode.value = 'local';
  failed.value = true;
};
const WorkoutRouteMap = defineAsyncComponent({
  loader: () => import('./WorkoutRouteMap.vue'),
  onError: (_error, _retry, fail) => {
    fail();
    fallBack();
  },
});

const modeItems = computed<SegmentItem<RouteViewMode>[]>(() => [
  { value: 'local', label: t.value.routeModeLocal },
  { value: 'map', label: t.value.routeModeMap },
]);
// 问同意的时候滑块先停在「地图」上，取消就滑回来。
const shownMode = computed<RouteViewMode>(() => (asking.value ? 'map' : mode.value));

const pick = (next: RouteViewMode) => {
  failed.value = false;
  if (next === 'local') {
    asking.value = false;
    mode.value = 'local';
    rememberRouteMode('local');
    return;
  }
  if (mapAlwaysAllowed() || allowedThisPage) {
    mode.value = 'map';
    rememberRouteMode('map');
    return;
  }
  asking.value = true;
  void nextTick(() => consentPanel.value?.querySelector<HTMLElement>('button')?.focus());
};
const consent = (always: boolean) => {
  if (always) allowMapAlways();
  else allowedThisPage = true;
  asking.value = false;
  mode.value = 'map';
  rememberRouteMode('map');
};
const cancelAsk = () => {
  asking.value = false;
};
const retryMap = () => {
  failed.value = false;
  attempt.value += 1;
  mode.value = 'map';
};
const onConsentKey = (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  cancelAsk();
};
</script>

<template>
  <!-- 没有 GPS 时不再占一整块空画布（U09）：收成一行状态。 -->
  <div v-if="!canvas" class="surface-card route-missing" role="status">
    <GlyphTile name="outdoor-run" tone="activity" :size="28" />
    <span class="route-missing-text">{{ notFetched ? fit?.error || t.routeNotFetched : t.routeMissing }}</span>
    <button v-if="notFetched && refetchable" class="button secondary" type="button" :disabled="fit?.busy" :title="t.refetchHint" @click="emit('refetch')">{{ t.refetch }}</button>
  </div>
  <section v-else class="surface-card series-card" :aria-label="t.routeAria">
    <div class="section-head">
      <GlyphTile name="outdoor-run" tone="activity" :size="42" />
      <div><p class="section-eyebrow">{{ t.eyebrowRoute }}</p><h2>{{ t.routeTitle }}</h2></div>
      <span v-if="mode === 'local'" class="route-note">{{ t.routeNote }}</span>
      <SegmentTrack class="route-mode" :items="modeItems" :model-value="shownMode" :aria-label="t.routeModeAria" compact no-wrap @update:model-value="pick" />
    </div>
    <div class="route-wrap" :class="{ 'has-notice': failed && mode === 'local' }">
      <WorkoutRouteMap v-if="mode === 'map' && settled" :key="attempt" :canvas="canvas" :cursor="cursorPoint" :label="t.routeMapAria" @failed="fallBack" />
      <div v-if="mode === 'local' || !settled" class="route-canvas-texture" aria-hidden="true"></div>
      <svg v-if="mode === 'local'" class="route-svg" :viewBox="canvas.viewBox" preserveAspectRatio="xMidYMid meet" role="img" :aria-label="t.routeSvgAria">
        <path v-for="(road, index) in canvas.ghosts" :key="`ghost-${index}`" class="ghost-road" :d="road.d" fill="none" :stroke-opacity="road.opacity" />
        <path class="route-glow" :class="{ dimmed: !!focusPath }" :d="canvas.glow" fill="none" />
        <path v-for="(segment, index) in canvas.segments" :key="`${segment.d}-${index}`" :class="{ dimmed: !!focusPath }" :d="segment.d" fill="none" :stroke="segment.color" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" />
        <path v-if="focusPath" class="route-focus-glow" :d="focusPath" fill="none" aria-hidden="true" />
        <path v-if="focusPath" class="route-focus-line" :d="focusPath" fill="none" aria-hidden="true" />
        <circle class="route-dot start" :cx="canvas.start.x" :cy="canvas.start.y" r="8" />
        <circle class="route-dot end" :cx="canvas.end.x" :cy="canvas.end.y" r="8" />
        <path class="route-end-mark" :transform="`translate(${canvas.end.x} ${canvas.end.y})`" d="M-3.6-3.6 3.6 3.6 M3.6-3.6-3.6 3.6" />
        <g v-for="(marker, index) in canvas.pauseMarkers" :key="`pause-${index}`" class="pause-mark" :transform="`translate(${marker.x} ${marker.y})`">
          <circle r="7" />
          <path d="M-2-2.6 V2.6 M2-2.6 V2.6" />
        </g>
        <g v-if="cursorPoint" class="route-cursor" :transform="`translate(${cursorPoint.x} ${cursorPoint.y})`" aria-hidden="true">
          <circle class="route-cursor-halo" r="17" />
          <circle class="route-cursor-dot" r="7.5" />
        </g>
      </svg>
      <div
        v-if="asking"
        ref="consentPanel"
        class="map-consent"
        role="dialog"
        aria-modal="false"
        aria-labelledby="route-map-consent-title"
        @keydown="onConsentKey"
      >
        <p id="route-map-consent-title" class="map-consent-title">{{ t.mapConsentTitle }}</p>
        <p class="map-consent-body">{{ t.mapConsentBody }}</p>
        <div class="map-consent-actions">
          <button type="button" class="button secondary" @click="cancelAsk">{{ t.mapConsentCancel }}</button>
          <button type="button" class="button secondary" @click="consent(false)">{{ t.mapConsentOnce }}</button>
          <button type="button" class="button primary" @click="consent(true)">{{ t.mapConsentAlways }}</button>
        </div>
      </div>
      <!-- 地图没加载出来：单独一条玻璃提示挂在画布顶上（曾是图例里的一行红字，2026-11-14 用户截图看着像报错），带重试。 -->
      <div v-if="failed && mode === 'local'" class="map-failed" role="status">
        <span>{{ t.mapFailed }}</span>
        <button type="button" class="map-retry" @click="retryMap">{{ t.mapRetry }}</button>
      </div>
      <div class="route-legend">
        <span><i class="neutral-dot"></i>{{ canvas.enoughPace ? t.routeLegendPace(canvas.validPaceCount) : t.routeLegendNoPace }}</span>
        <template v-if="canvas.enoughPace">
          <span><i class="fast-dot"></i>{{ t.legendFast }}</span>
          <span><i class="steady-dot"></i>{{ t.legendSteady }}</span>
          <span><i class="warm-dot"></i>{{ t.legendWarm }}</span>
          <span><i class="slow-dot"></i>{{ t.legendSlow }}</span>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.series-card { display: flex; flex-direction: column; padding: 16px 18px 18px; border-radius: var(--radius-lg); container-type: inline-size; }
.section-head { display: flex; flex: none; align-items: center; gap: 10px; margin-bottom: 13px; }
.section-head h2 { margin: 1px 0 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.section-eyebrow { margin: 0; color: var(--subtle); font-family: var(--font-mono); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: .16em; }
.route-note { margin-left: auto; color: var(--subtle); font-size: var(--fs-xs); }
.route-mode { flex: none; margin-left: auto; }
.route-note + .route-mode { margin-left: 4px; }
/* 画布是凹下去的一块：底色、纹理、描边都走 token，浅色主题自动换。
   平时 320 高；舞台给了窗口高（铺满 / 拉过下边）时跟着窗口伸缩，最矮 160——轨迹始终整条画在里面，
   不再被窗口切掉半截（2026-11-14 用户截图：看着像本地画布加载失败）。 */
.route-wrap { position: relative; flex: 1 1 max(160px, calc(320px + var(--fill-extra, 0px))); overflow: hidden; min-height: 160px; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.route-canvas-texture { position: absolute; inset: 0; pointer-events: none; background:
  radial-gradient(circle at 72% 22%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 42%),
  radial-gradient(circle at 18% 78%, color-mix(in srgb, var(--route-mint) 8%, transparent), transparent 46%),
  repeating-radial-gradient(circle at 40% 45%, color-mix(in srgb, var(--ink) 3%, transparent) 0 1px, transparent 1px 7px); }
.route-svg { position: absolute; inset: 10px 10px 42px; display: block; width: calc(100% - 20px); height: calc(100% - 52px); }
.has-notice .route-svg { top: 48px; height: calc(100% - 90px); }
.ghost-road { stroke: color-mix(in srgb, var(--accent) 70%, var(--ink)); stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.route-glow { stroke: color-mix(in srgb, var(--accent) 24%, transparent); stroke-width: 14; stroke-linecap: round; stroke-linejoin: round; transition: opacity 160ms ease; }
.route-svg path.dimmed { opacity: .24; transition: opacity 160ms ease; }
.route-focus-glow { stroke: color-mix(in srgb, var(--pace) 42%, transparent); stroke-width: 15; stroke-linecap: round; stroke-linejoin: round; }
.route-focus-line { stroke: var(--pace); stroke-width: 6.4; stroke-linecap: round; stroke-linejoin: round; }
.route-dot { stroke: var(--mat-inset); stroke-width: 2; }
.route-dot.start { fill: var(--route-mint); }
.route-dot.end { fill: var(--route-coral); }
.route-end-mark { fill: none; stroke: var(--mat-inset); stroke-width: 1.6; stroke-linecap: round; }
.pause-mark circle { fill: var(--mat-card-solid); stroke: var(--route-amber); stroke-width: 1.2; }
.pause-mark path { fill: none; stroke: var(--route-amber); stroke-width: 1.4; stroke-linecap: round; }
/* 图表悬停那一刻的位置：静态的一圈晕 + 实心点，不做动画（跟着指针每帧都在挪）。 */
.route-cursor { pointer-events: none; }
.route-cursor-halo { fill: color-mix(in srgb, var(--ink) 16%, transparent); }
.route-cursor-dot { fill: var(--ink); stroke: var(--mat-inset); stroke-width: 3; }
.map-consent { position: absolute; top: 50%; left: 50%; z-index: 2; width: min(380px, calc(100% - 32px)); padding: 16px 18px; border: 1px solid var(--mat-glass-line); border-radius: var(--radius-md); background: var(--mat-glass-strong); box-shadow: var(--mat-glass-shadow); backdrop-filter: blur(16px) saturate(1.2); transform: translate(-50%, -50%); }
.map-consent-title { margin: 0 0 6px; color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.map-consent-body { margin: 0 0 14px; color: var(--muted); font-size: var(--fs-sm); line-height: 1.5; }
.map-consent-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.map-failed { position: absolute; top: 10px; left: 50%; z-index: 2; display: flex; align-items: center; gap: 10px; max-width: calc(100% - 20px); padding: 5px 6px 5px 12px; border: 1px solid var(--mat-glass-line); border-radius: 999px; background: var(--mat-glass-strong); color: var(--muted); font-size: var(--fs-xs); transform: translateX(-50%); backdrop-filter: blur(16px) saturate(1.2); }
.map-failed span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.map-retry { flex: none; min-height: 26px; padding: 2px 12px; border: 0; border-radius: 999px; background: var(--mat-inset); color: var(--ink); font: inherit; cursor: pointer; }
.map-retry:hover, .map-retry:focus-visible { background: var(--surface); outline: none; }
.map-retry:focus-visible { box-shadow: 0 0 0 2px var(--focus); }
.route-legend { position: absolute; z-index: 1; right: 10px; bottom: 10px; left: 10px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 5px 9px; border: 1px solid var(--mat-glass-line); border-radius: 10px; background: var(--mat-glass-strong); color: var(--muted); font-size: var(--fs-2xs); }
.route-legend span { display: inline-flex; align-items: center; gap: 4px; }
.route-legend i { width: 9px; height: 4px; border-radius: 999px; background: var(--route-neutral); }
.route-legend .fast-dot { background: var(--route-mint); }
.route-legend .steady-dot { background: var(--route-cyan); }
.route-legend .warm-dot { background: var(--route-amber); }
.route-legend .slow-dot { background: var(--route-coral); }
.route-missing { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0; padding: 22px 14px 14px; border-radius: var(--radius-lg); color: var(--muted); font-size: var(--fs-sm); }
.route-missing-text { flex: 1 1 220px; min-width: 0; }
/* 卡窄（舞台上和别的卡并排）：「本地画布 · 不联网」那句让位，标题不被挤成两行（2026-11-14 截图）。 */
@container (max-width: 560px) { .route-note { display: none; } .route-note + .route-mode { margin-left: auto; } }
@media (max-width: 760px) { .route-wrap { flex-basis: max(160px, calc(240px + var(--fill-extra, 0px))); } .route-note { display: none; } .route-note + .route-mode { margin-left: auto; } }
</style>

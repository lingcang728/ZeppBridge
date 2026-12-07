<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { landingTheme } from './theme';
import { freshFrame, reelRoute, runReel } from './reel';
import { PlaybackClock } from './playback';
import { useShowcase } from './useShowcase';
import { reelCopy } from './reelCopy';
import type { LandingLocale } from '../../composables/useLandingLocale';

const props = defineProps<{ id: string; locale: LandingLocale; title: string; autoAdvance?: boolean }>();
const emit = defineEmits<{ complete: [] }>();
const root = ref<HTMLElement | null>(null), frame = ref<HTMLIFrameElement | null>(null);
const width = ref(0), ready = ref(false), src = ref(''), failed = ref(false), finished = ref(false);
const phase = ref('loading'), beat = ref('start'), attempt = ref(0);
const camera = ref({ x: 0, y: 0, zoom: 1 });
const cursor = ref({ x: 640, y: 400, pressed: false, visible: false });
const scale = computed(() => width.value / 1280);
const show = useShowcase(root);
const reel = computed(() => reelCopy(props.locale));
let resize: ResizeObserver | undefined, controller: AbortController | undefined, clock: PlaybackClock | undefined;
let loadTimer = 0, generation = 0;
let hasPlayed = false;
const post = (payload: Record<string, unknown>) => frame.value?.contentWindow?.postMessage({ source: 'zeppbridge-site', ...payload }, location.origin);
const load = () => {
  clearTimeout(loadTimer);
  src.value = '/?' + new URLSearchParams({ demo: '1', showcase: '1', scene: props.id, route: reelRoute(props.id), theme: landingTheme.value, lang: props.locale }).toString();
  loadTimer = window.setTimeout(() => { if (!ready.value) failed.value = true; }, 20000);
};
const stop = () => { generation++; controller?.abort(); clock?.dispose(); cursor.value.visible = false; };
const sync = () => {
  clock?.setPaused(!show.running.value);
  if (show.running.value) hasPlayed = true;
  // Let a new frame finish its initial render even when reduced motion awaits Play.
  // Otherwise its entrance can be frozen at opacity zero, leaving an empty preview.
  frame.value?.contentWindow?.__ZB_PRESENTATION__?.pause(hasPlayed && !show.running.value);
  if (!failed.value && ready.value) phase.value = finished.value ? 'complete' : show.running.value ? 'run' : 'paused';
};
const run = async () => {
  stop(); if (!ready.value) return;
  const token = generation;
  controller = new AbortController(); clock = new PlaybackClock(controller.signal);
  finished.value = false; failed.value = false; root.value?.removeAttribute('data-error'); sync();
  try {
    await clock.checkpoint();
    await runReel(frame.value!.contentWindow!, props.id, clock, {
      focus(el, zoom = 1) {
        if (!el || show.reduced.value) { camera.value = { x: 0, y: 0, zoom: 1 }; return; }
        const box = el.getBoundingClientRect();
        camera.value = { zoom, x: Math.min(0, Math.max(1280 * (1 - zoom), 640 - (box.x + box.width / 2) * zoom)),
          y: Math.min(0, Math.max(800 * (1 - zoom), 400 - (box.y + box.height / 2) * zoom)) };
      },
      pointer(x, y, pressed) { cursor.value = { x, y, pressed, visible: true }; },
      beat(name) { beat.value = name; if (name === 'conversation') cursor.value.visible = false; },
    });
    if (token !== generation) return;
    cursor.value.visible = false; finished.value = true; phase.value = 'complete';
    // 演完停一会儿再翻到下一项：最后一帧要让人看清。
    await clock.wait(1600);
    if (props.autoAdvance && !show.reduced.value) emit('complete');
    else show.finish();
  } catch (error) {
    if (token !== generation || controller.signal.aborted) return;
    failed.value = true; phase.value = 'error';
    root.value?.setAttribute('data-error', error instanceof Error ? error.message : String(error));
  }
};
const replay = () => { show.play(); if (!src.value) load(); else if (failed.value && !ready.value) { attempt.value++; load(); } else void run(); };
const toggle = () => { if (finished.value) replay(); else if (!show.running.value) show.play(); else show.toggle(); };
const message = (event: MessageEvent) => {
  if (event.origin !== location.origin || event.source !== frame.value?.contentWindow || event.data?.source !== 'zeppbridge-demo' || event.data.type !== 'ready') return;
  clearTimeout(loadTimer); ready.value = true; failed.value = false;
  post({ type: 'theme', value: landingTheme.value }); post({ type: 'locale', value: props.locale });
  void run();
};
/* 滚远了就把整个演示框卸掉（一个框就是一整个应用），滚回来再装；页面上同时只活着眼前这一两个。 */
const unload = () => {
  stop(); clearTimeout(loadTimer);
  src.value = ''; ready.value = false; failed.value = false; finished.value = false;
  phase.value = 'loading'; beat.value = 'start'; camera.value = { x: 0, y: 0, zoom: 1 };
  root.value?.removeAttribute('data-error'); show.reset();
};
watch(show.near, value => { if (value && !src.value) load(); });
watch(show.far, value => { if (value && src.value) unload(); });
watch(show.running, sync);
/* 换一镜：同一个框接着演，不重新加载整个应用（重载会黑一下再从骨架长出来）。
   只有要预置数据的那一镜（准备度偏低的「今天累了」）换一个新框。 */
watch(() => props.id, (id, previous) => {
  camera.value = { x: 0, y: 0, zoom: 1 }; beat.value = 'start'; show.reset();
  if (!src.value) return;
  // 「一键粘回」被半路点走时，交给 AI 页同样停在等对话回来：也换新框。
  if (freshFrame(id, previous ?? null) || (previous === 'receive' && !finished.value)) { stop(); ready.value = false; attempt.value++; load(); } else void run();
});
watch(() => props.locale, value => post({ type: 'locale', value }));
watch(landingTheme, value => post({ type: 'theme', value }));
onMounted(() => {
  window.addEventListener('message', message);
  resize = new ResizeObserver(entries => { width.value = entries[0]?.contentRect.width ?? 0; });
  if (root.value) resize.observe(root.value);
});
onBeforeUnmount(() => { stop(); clearTimeout(loadTimer); resize?.disconnect(); window.removeEventListener('message', message); });
</script>

<template>
  <figure ref="root" class="motion-reel" :data-reel="id" :data-phase="phase" :data-beat="beat">
    <div class="reel-scaler">
      <div class="reel-device" :style="{ transform: `scale(${scale})` }">
        <div class="reel-camera" :style="{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }">
          <iframe v-if="src" :key="attempt" ref="frame" :src="src" :title="title" :class="{ shown: ready }" tabindex="-1" inert />
          <i v-if="cursor.visible" class="reel-pointer" :class="{ pressed: cursor.pressed }" :style="{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }" aria-hidden="true"></i>
        </div>
      </div>
      <div v-if="!ready" class="reel-placeholder" :aria-label="reel.preparing"><div></div><div></div><div></div></div>
      <div v-if="failed" class="reel-error" role="status"><span>{{ reel.failed }}</span><button type="button" @click="replay">{{ reel.retry }}</button></div>
      <!-- 播放控制只留两枚图标，浮在画面右下角：不在画面底下另起一行小字。 -->
      <div v-if="!failed" class="reel-controls">
        <button v-if="!finished" type="button" class="reel-btn playback-replay" :aria-label="reel.replay" :title="reel.replay" @click="replay">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /><path d="M4.5 3.5v4.2h4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <button type="button" class="reel-btn playback-toggle" :aria-pressed="show.running.value && !finished" :aria-label="finished ? reel.replay : show.running.value ? reel.pause : reel.play" :title="finished ? reel.replay : show.running.value ? reel.pause : reel.play" @click="toggle">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <template v-if="finished"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /><path d="M4.5 3.5v4.2h4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></template>
            <template v-else-if="show.running.value"><rect x="6.5" y="5" width="3.8" height="14" rx="1.3" fill="currentColor" /><rect x="13.7" y="5" width="3.8" height="14" rx="1.3" fill="currentColor" /></template>
            <path v-else d="M8 5.4v13.2a.8.8 0 0 0 1.2.7l10.3-6.6a.8.8 0 0 0 0-1.4L9.2 4.7A.8.8 0 0 0 8 5.4Z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
    <figcaption class="reel-caption">{{ title }}</figcaption>
  </figure>
</template>

<style scoped>
.motion-reel { position: relative; margin: 0; min-width: 0; }
.reel-scaler { position: relative; overflow: hidden; aspect-ratio: 8 / 5; border: 1px solid var(--line); border-radius: 20px; background: var(--surface); isolation: isolate; }
.reel-device { width: 1280px; height: 800px; transform-origin: 0 0; }
.reel-camera { width: 1280px; height: 800px; transform-origin: 0 0; transition: transform 450ms cubic-bezier(.22,1,.36,1); }
iframe { position: absolute; inset: 0; width: 1280px; height: 800px; border: 0; opacity: 0; pointer-events: none; transition: opacity 550ms ease; }
iframe.shown { opacity: 1; }
.reel-pointer { position: absolute; top: -10px; left: -10px; width: 20px; height: 20px; border: 2px solid var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); border-radius: 50%; pointer-events: none; transition: transform 140ms linear, background 150ms ease; box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 12%, transparent); }
.reel-pointer.pressed { background: var(--accent); }
.reel-placeholder { position: absolute; inset: 12% 7%; display: grid; grid-template-columns: 1fr 1fr; gap: 18px; opacity: .6; }
.reel-placeholder div { border: 1px solid var(--line); border-radius: 18px; background: var(--bg); }
.reel-placeholder div:first-child { grid-column: span 2; }
.reel-controls { position: absolute; right: 14px; bottom: 14px; z-index: 2; display: flex; gap: 8px; opacity: 0; transition: opacity 200ms ease; }
.motion-reel:hover .reel-controls, .reel-controls:focus-within { opacity: 1; }
/* 平时不压在演示画面上（右下角常有应用自己的按钮）；悬停、键盘聚焦、停住或演完时才浮出来，触屏上常驻。 */
.motion-reel:not([data-phase='run']):not([data-phase='loading']) .reel-controls { opacity: 1; }
@media (hover: none) { .reel-controls { opacity: .9; } }
.reel-btn { display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border: 1px solid color-mix(in srgb, var(--ink) 12%, transparent); border-radius: 50%; color: var(--ink); background: color-mix(in srgb, var(--bg) 72%, transparent); -webkit-backdrop-filter: blur(14px) saturate(1.3); backdrop-filter: blur(14px) saturate(1.3); box-shadow: 0 6px 18px -8px rgba(0,0,0,.35); cursor: pointer; transition: background 180ms ease, transform 250ms cubic-bezier(.22,1,.36,1); }
.reel-btn:hover { background: color-mix(in srgb, var(--bg) 90%, transparent); }
.reel-btn:active { transform: scale(.92); }
.reel-caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.reel-error button { min-height: 32px; padding: 4px 12px; border: 0; border-radius: 999px; color: var(--ink); background: var(--surface); font: inherit; cursor: pointer; }
.reel-error { position: absolute; inset: auto 12px 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 14px; border-radius: 12px; background: var(--bg); font-size: 13px; }
@media(max-width:720px) { .reel-scaler { border-radius: 12px; } }
@media(prefers-reduced-motion:reduce) { .reel-camera, iframe, .reel-pointer { transition: none; } }
</style>

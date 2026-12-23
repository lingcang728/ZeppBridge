<script setup lang="ts">
/* 裁掉运动的头尾：一条缩略曲线（速度，没有就心率、海拔），拖两头的把手选留下哪一段。
   只在整场记录上选（裁剪过的要先撤销），确定以后由来源信息卡去写。 */
import { computed, ref } from 'vue';
import ModalDialog from '../ModalDialog.vue';
import { useMessages } from '../../i18n';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDuration } from '../../lib/format';
import { isTrimmed, moveHandle, trimCurve, type TrimRange } from '../../lib/workoutTrim';
import type { WorkoutSeriesSample } from '../../types';
import { trimMessages } from './trim.i18n';

const props = defineProps<{ start: string; end: string; samples: WorkoutSeriesSample[]; busy: boolean; error: string | null; origin?: HTMLElement | null }>();
const emit = defineEmits<{ close: []; confirm: [start: string, end: string] }>();
const t = useMessages(trimMessages);

const whole: TrimRange = { start: Date.parse(props.start), end: Date.parse(props.end) };
const range = ref<TrimRange>({ ...whole });
const span = whole.end - whole.start;
const curve = computed(() => trimCurve(props.samples, whole));
const percent = (at: number) => (span > 0 ? (at - whole.start) / span * 100 : 0);
const clock = (at: number) => displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(at));
const changed = computed(() => isTrimmed(range.value, whole));
const kept = computed(() => formatDuration(Math.round((range.value.end - range.value.start) / 60_000)));

/* 曲线下的面积：每一段折线补上底边闭合成多边形。 */
const areas = computed(() => curve.value.map((line) => {
  const pts = line.trim().split(' ');
  const firstX = pts[0]!.split(',')[0];
  const lastX = pts[pts.length - 1]!.split(',')[0];
  return `${line} ${lastX},100 ${firstX},100`;
}));
/* 留下的那一段：亮色曲线只在两把手之间露出来，外面是一层淡的。 */
const keptClip = computed(() => `inset(0 ${100 - percent(range.value.end)}% 0 ${percent(range.value.start)}%)`);

const track = ref<HTMLElement | null>(null);
const dragging = ref<'start' | 'end' | null>(null);
/* 点在轨道上离把手较远时，把手滑过去（一小段弹簧），不是瞬移；拖动途中紧跟指针。 */
const gliding = ref(false);
let glideTimer: number | undefined;
const timeAt = (event: PointerEvent) => {
  const box = track.value!.getBoundingClientRect();
  return whole.start + (event.clientX - box.left) / box.width * span;
};
const set = (handle: 'start' | 'end', value: number) => { range.value = moveHandle(range.value, whole, handle, value); };
// 按在哪头近就拖哪头：细细的把手不好抓，整条轨道都能按。
const onDown = (event: PointerEvent) => {
  if (props.busy || event.button !== 0 || !track.value) return;
  const at = timeAt(event);
  dragging.value = Math.abs(at - range.value.start) <= Math.abs(at - range.value.end) ? 'start' : 'end';
  track.value.setPointerCapture(event.pointerId);
  track.value.querySelector<HTMLElement>(`[data-handle="${dragging.value}"]`)?.focus({ preventScroll: true });
  if (Math.abs(at - range.value[dragging.value]) > span * 0.03) {
    gliding.value = true;
    window.clearTimeout(glideTimer);
    glideTimer = window.setTimeout(() => { gliding.value = false; }, 320);
  }
  set(dragging.value, at);
  event.preventDefault();
};
const onMove = (event: PointerEvent) => { if (dragging.value) set(dragging.value, timeAt(event)); };
const onUp = () => { dragging.value = null; };
const onKey = (event: KeyboardEvent, handle: 'start' | 'end') => {
  const step = event.shiftKey ? 60_000 : 5_000;
  const now = range.value[handle];
  const targets: Record<string, number> = { ArrowLeft: now - step, ArrowDown: now - step, ArrowRight: now + step, ArrowUp: now + step, Home: whole.start, End: whole.end };
  if (!(event.key in targets)) return;
  event.preventDefault();
  set(handle, targets[event.key]);
};
const confirm = () => {
  if (changed.value && !props.busy) emit('confirm', new Date(range.value.start).toISOString(), new Date(range.value.end).toISOString());
};
</script>

<template>
  <ModalDialog labelledby="workout-trim-title" :origin="origin" :max-width="620" @close="emit('close')">
    <form class="trim" @submit.prevent="confirm">
      <h2 id="workout-trim-title">{{ t.title }}</h2>
      <div ref="track" :class="['trim-track', { 'is-dragging': dragging, 'is-gliding': gliding }]" :style="{ '--a': `${percent(range.start)}%`, '--b': `${percent(range.end)}%` }"
        @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
        <svg class="curve is-dim" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline v-for="(line, i) in curve" :key="i" :points="line" />
        </svg>
        <svg class="curve is-kept" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" :style="{ clipPath: keptClip }">
          <defs><linearGradient id="trim-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="fill-top" /><stop offset="1" class="fill-bottom" /></linearGradient></defs>
          <polygon v-for="(area, i) in areas" :key="`a${i}`" :points="area" fill="url(#trim-fill)" />
          <polyline v-for="(line, i) in curve" :key="i" :points="line" />
        </svg>
        <span class="cut is-left" aria-hidden="true"></span><span class="cut is-right" aria-hidden="true"></span>
        <span :class="['handle', 'is-start', { 'is-active': dragging === 'start' }]" data-handle="start" role="slider" :tabindex="busy ? -1 : 0" :aria-label="t.startHandle" :aria-valuemin="whole.start" :aria-valuemax="range.end"
          :aria-valuenow="range.start" :aria-valuetext="clock(range.start)" @keydown="onKey($event, 'start')"><i></i><b class="bubble" aria-hidden="true">{{ clock(range.start) }}</b></span>
        <span :class="['handle', 'is-end', { 'is-active': dragging === 'end' }]" data-handle="end" role="slider" :tabindex="busy ? -1 : 0" :aria-label="t.endHandle" :aria-valuemin="range.start" :aria-valuemax="whole.end"
          :aria-valuenow="range.end" :aria-valuetext="clock(range.end)" @keydown="onKey($event, 'end')"><i></i><b class="bubble" aria-hidden="true">{{ clock(range.end) }}</b></span>
      </div>
      <dl>
        <div><dt>{{ t.startHandle }}</dt><dd>{{ clock(range.start) }}</dd></div>
        <div class="kept"><dt>{{ t.kept }}</dt><dd>{{ kept }}</dd></div>
        <div><dt>{{ t.endHandle }}</dt><dd>{{ clock(range.end) }}</dd></div>
      </dl>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" class="button button-secondary" :disabled="busy" @click="emit('close')">{{ t.cancel }}</button>
        <button type="submit" class="button button-primary" :disabled="busy || !changed">{{ t.confirm }}</button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.trim { display: grid; gap: 18px; }
.trim h2, .trim p { margin: 0; }
.trim h2 { font-size: var(--fs-xl); }
/* 剪辑条：留下的那段是彩色曲线和一层淡淡的底色；剪掉的两头盖一层薄纱、曲线退成灰。
   两头各一根细竖线加一枚小圆角把手（不是一圈粗黑框），拖的时候把手头上浮出时刻。 */
.trim-track { --a: 0%; --b: 100%; position: relative; height: 128px; margin: 26px 14px 0; border-radius: 14px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); cursor: ew-resize; touch-action: none; user-select: none; }
.curve { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; pointer-events: none; }
.curve polyline { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
.curve.is-dim polyline { stroke: color-mix(in srgb, var(--ink) 22%, transparent); }
.curve.is-kept polyline { stroke: var(--accent); }
.fill-top { stop-color: var(--accent); stop-opacity: .28; }
.fill-bottom { stop-color: var(--accent); stop-opacity: 0; }
.cut { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--bg) 42%, transparent); pointer-events: none; }
.cut.is-left { left: 0; width: var(--a); border-radius: 14px 0 0 14px; }
.cut.is-right { left: var(--b); right: 0; border-radius: 0 14px 14px 0; }
.handle { position: absolute; top: -6px; bottom: -6px; left: var(--a); z-index: 1; display: grid; place-items: center; width: 28px; margin-left: -14px; outline: none; cursor: ew-resize; }
.handle.is-end { left: var(--b); }
.handle::before { position: absolute; top: 6px; bottom: 6px; left: 50%; width: 2px; content: ''; border-radius: 2px; background: var(--accent); translate: -1px 0; }
.handle i { position: relative; width: 12px; height: 38px; border-radius: 999px; background: var(--mat-card-solid, var(--bg)); box-shadow: 0 0 0 2px var(--accent), 0 4px 12px rgb(var(--drop) / calc(.22 * var(--drop-k)));
  transition: scale .28s var(--ease-spring), box-shadow .2s ease; }
.handle.is-active i { scale: 1.15; box-shadow: 0 0 0 2px var(--accent), 0 8px 20px rgb(var(--drop) / calc(.3 * var(--drop-k))); }
.handle:focus-visible i { box-shadow: 0 0 0 2px var(--accent), 0 0 0 5px var(--focus); }
/* 拖着的时候把手头上浮出当前时刻，松手收回。 */
.bubble { position: absolute; bottom: calc(100% + 4px); left: 50%; padding: 3px 9px; border-radius: 999px; background: var(--accent); color: var(--accent-ink);
  font-family: var(--font-num); font-size: var(--fs-xs); font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap;
  opacity: 0; translate: -50% 6px; scale: .9; pointer-events: none; transition: opacity .16s ease, translate .3s var(--ease-spring), scale .3s var(--ease-spring); }
.handle.is-active .bubble, .handle:focus-visible .bubble { opacity: 1; translate: -50% 0; scale: 1; }
/* 点在离把手远的地方：把手和薄纱滑过去，不瞬移。 */
.trim-track.is-gliding .handle, .trim-track.is-gliding .cut { transition: left .3s var(--ease-out), width .3s var(--ease-out); }
.trim-track.is-gliding .curve.is-kept { transition: clip-path .3s var(--ease-out); }
dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; font-variant-numeric: tabular-nums; }
dl > div { display: grid; gap: 3px; min-width: 0; }
dl > div:nth-child(2) { justify-items: center; text-align: center; }
dl > div:nth-child(3) { justify-items: end; text-align: right; }
dt { color: var(--muted); font-size: var(--fs-xs); font-weight: 550; }
dd { margin: 0; color: var(--ink); font-family: var(--font-num); font-size: var(--fs-lg); font-weight: 650; }
.kept dd { color: var(--accent); }
@media (prefers-reduced-motion: reduce) { .handle i, .bubble { transition: none; } .trim-track.is-gliding .handle, .trim-track.is-gliding .cut, .trim-track.is-gliding .curve.is-kept { transition: none; } }
.error { color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
</style>

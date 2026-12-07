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

const track = ref<HTMLElement | null>(null);
const dragging = ref<'start' | 'end' | null>(null);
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
      <div ref="track" :class="['trim-track', { 'is-dragging': dragging }]" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline v-for="(line, i) in curve" :key="i" :points="line" />
        </svg>
        <span class="cut is-head" :style="{ width: `${percent(range.start)}%` }"></span>
        <span class="cut is-tail" :style="{ width: `${100 - percent(range.end)}%` }"></span>
        <span class="handle" data-handle="start" role="slider" :tabindex="busy ? -1 : 0" :aria-label="t.startHandle" :aria-valuemin="whole.start" :aria-valuemax="range.end"
          :aria-valuenow="range.start" :aria-valuetext="clock(range.start)" :style="{ left: `${percent(range.start)}%` }" @keydown="onKey($event, 'start')"></span>
        <span class="handle" data-handle="end" role="slider" :tabindex="busy ? -1 : 0" :aria-label="t.endHandle" :aria-valuemin="range.start" :aria-valuemax="whole.end"
          :aria-valuenow="range.end" :aria-valuetext="clock(range.end)" :style="{ left: `${percent(range.end)}%` }" @keydown="onKey($event, 'end')"></span>
      </div>
      <dl>
        <div><dt>{{ t.startHandle }}</dt><dd>{{ clock(range.start) }}</dd></div>
        <div><dt>{{ t.kept }}</dt><dd>{{ kept }}</dd></div>
        <div><dt>{{ t.endHandle }}</dt><dd>{{ clock(range.end) }}</dd></div>
      </dl>
      <p class="hint">{{ t.hint }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" class="button button-secondary" :disabled="busy" @click="emit('close')">{{ t.cancel }}</button>
        <button type="submit" class="button button-primary" :disabled="busy || !changed">{{ t.confirm }}</button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.trim { display: grid; gap: 14px; }
.trim h2, .trim p { margin: 0; }
.trim h2 { font-size: var(--fs-xl); }
.trim-track { position: relative; height: 132px; border-radius: 14px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); cursor: ew-resize; touch-action: none; user-select: none; }
.trim-track svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; }
.trim-track polyline { fill: none; stroke: var(--accent); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
.cut { position: absolute; top: 0; bottom: 0; background: var(--mat-card-solid); opacity: .74; pointer-events: none; }
.cut.is-head { left: 0; border-radius: 14px 0 0 14px; }
.cut.is-tail { right: 0; border-radius: 0 14px 14px 0; }
.handle { position: absolute; top: 0; bottom: 0; width: 22px; margin-left: -11px; outline: none; }
.handle::before { position: absolute; top: 0; bottom: 0; left: 50%; width: 3px; margin-left: -1.5px; content: ''; border-radius: 2px; background: var(--accent); }
.handle::after { position: absolute; top: 50%; left: 50%; width: 14px; height: 34px; margin: -17px 0 0 -7px; content: ''; border-radius: 8px; background: var(--accent); box-shadow: 0 2px 8px rgba(0, 0, 0, .28); }
.handle:focus-visible::after { box-shadow: 0 0 0 3px var(--focus); }
dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; font-variant-numeric: tabular-nums; }
dl > div { display: grid; gap: 2px; min-width: 0; }
dl > div:nth-child(2) { justify-items: center; text-align: center; }
dl > div:nth-child(3) { justify-items: end; text-align: right; }
dt { color: var(--subtle); font-size: var(--fs-xs); }
dd { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 650; }
.hint { color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
.error { color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
</style>

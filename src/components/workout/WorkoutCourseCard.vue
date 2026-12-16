<script setup lang="ts">
/**
 * 「同一课程」卡：同一份课表（课程名一样）练过的几次，快段平均配速和恢复时心率回落各一条折线，本次那一点加大。
 * 配速越往上越快，回落越往上越多——两条线都是「往上 = 变好」。次数多了只给首、末和本次标数，挨着本次的让位。
 * 按卡的实际宽度画（不等比缩放），字始终是界面字号。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import type { CourseSession } from '../../types';
import { formatPaceSeconds } from '../../lib/metricSeries';
import { intlLocale } from '../../i18n';
import { useSegmentsText } from './segments.i18n';

const props = defineProps<{ sessions: CourseSession[]; workoutId: string }>();
const t = useSegmentsText();

const root = ref<HTMLElement | null>(null);
const width = ref(320);
let sizer: ResizeObserver | null = null;
onMounted(() => {
  if (!root.value || typeof ResizeObserver === 'undefined') return;
  sizer = new ResizeObserver(([entry]) => { if (entry) width.value = Math.max(220, entry.contentRect.width); });
  sizer.observe(root.value);
});
onBeforeUnmount(() => sizer?.disconnect());
const EDGE = 26;
/** 标签之间至少隔这么宽，不然让给本次那一点。 */
const LABEL_ROOM = 58;

const day = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));

interface Line { key: string; title: string; tone: string; path: string; points: { x: number; y: number; label: string; date: string; current: boolean; show: boolean }[] }
const line = (key: string, title: string, tone: string, values: (number | undefined)[], format: (value: number) => string, higherIsBetter: boolean): Line | null => {
  const rows = props.sessions.map((session, index) => ({ session, index, value: values[index] })).filter((row): row is typeof row & { value: number } => row.value != null);
  if (rows.length < 2) return null;
  const lo = Math.min(...rows.map((row) => row.value));
  const hi = Math.max(...rows.map((row) => row.value));
  const pad = (hi - lo) * 0.25 || 1;
  const span = width.value - EDGE * 2;
  const step = span / (rows.length - 1);
  const every = step >= LABEL_ROOM;
  const currentX = rows.findIndex((row) => row.session.workout_id === props.workoutId);
  const points = rows.map((row, index) => {
    const share = (row.value - lo + pad) / (hi - lo + pad * 2);
    const current = index === currentX;
    const x = EDGE + index * step;
    const edge = index === 0 || index === rows.length - 1;
    const clear = currentX < 0 || current || Math.abs(index - currentX) * step >= LABEL_ROOM;
    return {
      x,
      y: 74 - (higherIsBetter ? share : 1 - share) * 56,
      label: format(row.value),
      date: current ? t.value.courseThis : day(row.session.start_time),
      current,
      show: current || (clear && (every || edge)),
    };
  });
  return { key, title, tone, path: points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(''), points };
};
const rowsDense = (item: Line) => item.points.length > 12;
const lines = computed(() => [
  line('pace', t.value.courseFast, 'var(--accent)', props.sessions.map((session) => session.fast_pace_s_per_km), formatPaceSeconds, false),
  line('drop', t.value.courseDrop, 'var(--activity)', props.sessions.map((session) => session.recovery_drop_bpm), (value) => `↓${Math.round(value)}`, true),
].filter((item): item is Line => item != null));
</script>

<template>
  <section ref="root" class="surface-card course-card" :aria-label="t.courseTitle(sessions.length)">
    <div class="section-head">
      <GlyphTile name="training-load" tone="accent" :size="40" />
      <h2>{{ t.courseTitle(sessions.length) }}</h2>
    </div>
    <div class="lines">
      <figure v-for="item in lines" :key="item.key">
        <figcaption>{{ item.title }}</figcaption>
        <svg :viewBox="`0 0 ${width} 100`" :width="width" height="100" role="img" :aria-label="item.title">
          <path :d="item.path" :style="{ stroke: item.tone }" />
          <g v-for="(point, index) in item.points" :key="index">
            <circle :cx="point.x" :cy="point.y" :r="point.current ? 6 : rowsDense(item) ? 3 : 4" :class="{ current: point.current }" :style="{ fill: point.current ? 'var(--ink)' : item.tone }" />
            <text v-if="point.show" :x="point.x" :y="point.y - 11" class="value">{{ point.label }}</text>
            <text v-if="point.show" :x="point.x" y="96" class="date" :class="{ current: point.current }">{{ point.date }}</text>
          </g>
        </svg>
      </figure>
    </div>
  </section>
</template>

<style scoped>
.course-card { container-type: inline-size; padding: 22px; }
.section-head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.section-head h2 { margin: 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.lines { display: grid; gap: 16px; }
figure { margin: 0; }
figcaption { margin-bottom: 4px; color: var(--muted); font-size: var(--fs-sm); }
svg { display: block; max-width: 100%; overflow: visible; }
path { fill: none; stroke-width: 2.4; stroke-linejoin: round; }
circle { stroke: var(--mat-card-solid, var(--surface)); stroke-width: 2; }
text { font-family: 'Inter', var(--font-sans); text-anchor: middle; font-variant-numeric: tabular-nums; }
.value { fill: var(--ink); font-size: 12.5px; font-weight: 600; }
.date { fill: var(--subtle); font-size: 11.5px; }
.date.current { fill: var(--ink); font-weight: 600; }
</style>

<script setup lang="ts">
/* 运动详情的「概要」卡：顶行设备 + 彩色精致天气 SVG；核心主指标（最多 4 格满行，图标与标签同行更紧凑），
   次级指标收进居中连贯的竖线分段条，干掉松垮留白和底部长句。 */
import DeviceVisual from '../DeviceVisual.vue';
import GlyphTile from '../GlyphTile.vue';
import WorkoutWeather from './WorkoutWeather.vue';
import type { HeroMetric } from '../../composables/useWorkoutPresentation';
import type { WorkoutMetrics } from '../../composables/useWorkoutDetail';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fontsReady } from '../../lib/fontsReady';
import { dataScopeLabel, workoutLabel } from '../../lib/labels';
import { useMessages } from '../../i18n';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';

const props = defineProps<{
  workout: WorkoutMetrics;
  displayType: string;
  deviceName: string;
  deviceImage: string | null | undefined;
  deviceKind: string;
  metrics: HeroMetric[];
  /** 海拔从哪来：挂在海拔那格的悬停提示上。 */
  altitudeNote?: string;
}>();
const t = useMessages(workoutDetailMessages);

const isMissing = (metric: HeroMetric) => metric.value === t.value.notProvided || metric.value === '—';
const shownMetrics = computed(() => props.metrics.filter((metric) => !isMissing(metric)));

const PRIMARY_MAX = 4;
const primaryMetrics = computed(() => shownMetrics.value.slice(0, PRIMARY_MAX));
const secondaryMetrics = computed(() => shownMetrics.value.slice(PRIMARY_MAX));

const list = ref<HTMLElement | null>(null);
const tileMin = ref(0);
const listWidth = ref(0);
const TILE_PADDING = 58;
const TILE_GAP = 8;
let pen: CanvasRenderingContext2D | null | undefined;
const measure = () => {
  const label = list.value?.querySelector('.metric-label');
  pen ??= label ? document.createElement('canvas').getContext('2d') : undefined;
  if (!label || !pen) return;
  const style = getComputedStyle(label);
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const words = primaryMetrics.value.flatMap((metric) => metric.label.split(/\s+/));
  tileMin.value = Math.ceil(Math.max(0, ...words.map((word) => pen!.measureText(word).width))) + TILE_PADDING;
};

const columns = computed(() => {
  const count = primaryMetrics.value.length;
  const min = Math.max(132, tileMin.value);
  if (!listWidth.value || !count) return count || 4;
  const perRow = Math.max(1, Math.floor((listWidth.value + TILE_GAP) / (min + TILE_GAP)));
  return count <= perRow ? count : Math.ceil(count / Math.ceil(count / perRow));
});

let sizer: ResizeObserver | null = null;
let rafId = 0;
onMounted(() => {
  measure();
  void fontsReady().then(measure);
  if (list.value && typeof ResizeObserver !== 'undefined') {
    sizer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const w = Math.round(entry.contentRect.width);
      if (w === listWidth.value) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => { listWidth.value = w; });
    });
    sizer.observe(list.value);
  }
});
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  sizer?.disconnect();
});
watch(() => primaryMetrics.value.map((metric) => metric.label).join('|'), measure, { flush: 'post' });
</script>

<template>
  <section class="workout-hero" :aria-label="t.heroAria">
    <div class="hero-copy">
      <div class="hero-device">
        <DeviceVisual v-if="deviceImage" :src="deviceImage" :alt="deviceName" :kind="deviceKind" />
      </div>
      <div class="hero-title-group">
        <p class="hero-device-name">{{ deviceName }}</p>
        <div class="type-evidence">
          <details class="type-details">
            <summary>{{ t.evidenceSummary }}</summary>
            <div class="type-details-body" :aria-label="t.typeEvidenceAria">
              <span class="source-chip"><GlyphTile name="verified" :size="18" />{{ t.decodedLocally }} · {{ dataScopeLabel(workout.source_scope) }}</span>
              <span class="chip">{{ t.zeppRawCode(workout.zepp_type === undefined || workout.zepp_type === null ? t.notProvided : String(workout.zepp_type)) }}</span>
              <span class="chip">{{ t.zeppBridgeMatch(workoutLabel(workout.normalized_type)) }}</span>
              <span v-if="workout.custom_label" class="chip">{{ t.customName(String(workout.zepp_type), workout.custom_label) }}</span>
            </div>
          </details>
        </div>
      </div>
      <WorkoutWeather v-if="workout.cloud_summary?.weather" :weather="workout.cloud_summary.weather" />
    </div>

    <div ref="list" class="metric-list" :aria-label="t.metricListAria" :style="{ '--tiles': columns, '--tile-min': `${Math.max(132, tileMin)}px` }">
      <div v-for="metric in primaryMetrics" :key="metric.label" :class="['metric-tile', `tone-${metric.tone}`]" :title="metric.tone === 'altitude' ? altitudeNote : undefined">
        <div class="metric-head">
          <GlyphTile :name="metric.icon" :tone="metric.tone" :role="metric.role" :size="26" />
          <p class="metric-label">{{ metric.label }}</p>
        </div>
        <p class="metric-value"><strong>{{ metric.value }}</strong><span v-if="metric.unit">{{ metric.unit }}</span></p>
      </div>
    </div>

    <dl v-if="secondaryMetrics.length" class="secondary-strip">
      <div v-for="metric in secondaryMetrics" :key="metric.label" class="sec-item" :title="metric.tone === 'altitude' ? altitudeNote : undefined">
        <dt>{{ metric.label }}</dt>
        <dd><strong>{{ metric.value }}</strong><span v-if="metric.unit">{{ metric.unit }}</span></dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.workout-hero {
  position: relative;
  overflow: hidden;
  display: grid;
  gap: 9px;
  padding: 13px 16px;
  border: 1px solid var(--mat-line);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(circle at 88% 12%, color-mix(in srgb, var(--activity) 11%, transparent), transparent 34%),
    var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
  container-type: inline-size;
}
.hero-copy { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-width: 0; }
.hero-device { display: grid; justify-items: center; flex: 0 0 auto; }
.hero-device :deep(.device-visual) { width: 46px; height: 46px; flex-basis: 46px; border-radius: 12px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.hero-device :deep(.device-visual img) { padding: 4px; }
.hero-title-group { min-width: 0; }
.source-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 27px; padding: 3px 10px 3px 5px; border: 1px solid transparent; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-size: var(--fs-xs); }
.hero-device-name { margin: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; }
.type-evidence { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 10px; margin-top: 2px; color: var(--muted); font-size: var(--fs-xs); }
.type-details summary { display: inline-flex; align-items: center; min-height: 22px; color: var(--subtle); cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
.type-details summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
.type-details[open] summary { color: var(--muted); }
.type-details-body { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 10px; margin-top: 6px; }

/* 核心主指标：图标与标签同行，高度紧致，不再空旷。 */
.metric-list { position: relative; z-index: 1; display: grid; grid-template-columns: repeat(auto-fit, minmax(max(min(100%, var(--tile-min)), calc((100% - (var(--tiles, 4) - 1) * 8px) / var(--tiles, 4))), 1fr)); gap: 8px; }
.metric-tile {
  --tile-tone: var(--accent);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
  padding: 9px 12px;
  border-radius: 12px;
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--tile-tone) 10%, transparent), transparent 68%),
    var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
}
.metric-tile.tone-heart { --tile-tone: var(--heart); }
.metric-tile.tone-pace { --tile-tone: var(--pace); }
.metric-tile.tone-altitude { --tile-tone: var(--altitude); }
.metric-tile.tone-training { --tile-tone: var(--training); }
.metric-tile.tone-activity { --tile-tone: var(--activity); }
.metric-tile.tone-sleep { --tile-tone: var(--sleep); }
.metric-tile.tone-calories { --tile-tone: var(--calories); }
.metric-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.metric-label { margin: 0; overflow: hidden; color: var(--muted); font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.metric-value { display: flex; align-items: baseline; gap: 5px; margin: 0; flex-wrap: wrap; }
.metric-value strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-2xl); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; font-weight: 700; letter-spacing: -.02em; line-height: 1.15; }
.metric-value span { color: var(--muted); font-size: var(--fs-xs); }

/* 次级指标：居中连贯、用细竖线分段，消除右侧大片黑空。 */
.secondary-strip {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
  margin: 0;
  padding: 7px 6px;
  border-radius: 11px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
  font-variant-numeric: tabular-nums;
}
.sec-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  padding: 2px 10px;
  text-align: center;
}
.sec-item + .sec-item::before {
  position: absolute;
  top: 18%;
  bottom: 18%;
  left: 0;
  width: 1px;
  content: '';
  background: var(--mat-line);
}
.sec-item dt { max-width: 100%; overflow: hidden; color: var(--subtle); font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.sec-item dd { display: inline-flex; align-items: baseline; justify-content: center; gap: 3px; margin: 0; }
.sec-item strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-md); font-weight: 650; letter-spacing: -.01em; }
.sec-item span { color: var(--subtle); font-size: var(--fs-2xs); }

@container (max-width: 640px) {
  .workout-hero { padding: 14px; }
  .hero-device :deep(.device-visual) { width: 48px; height: 48px; flex-basis: 48px; }
  .metric-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .secondary-strip { grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); gap: 8px 0; }
}
</style>

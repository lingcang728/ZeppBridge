<script setup lang="ts">
/**
 * 嵌在心率卡图下的全跑步自适应节奏条：
 * - 间歇课：快段配速 + 恢复 ↓bpm；
 * - 手动计圈 / 长距离匀速跑：严格按 1 公里一格（与上方「分段」卡 1:1 统一口径），多段时横向丝滑滚动；
 * - 无顶部怪红线、无井号、严格居中；悬停或点击写入全局 useWorkoutFocusSpan，
 *   全图（心率/配速/海拔/步频）同步亮起睡眠同款无边框柔光带 + 轨迹同步高亮。
 */
import { computed } from 'vue';
import type { RhythmModel, RhythmStage } from '../../lib/workoutSignals';
import { formatPaceSeconds } from '../../lib/metricSeries';
import {
  lockedFocusKey,
  setHoverFocusSpan,
  toggleLockedFocusSpan,
  workoutFocusSpan,
  type WorkoutFocusSpan,
} from '../../composables/useWorkoutFocusSpan';
import { useSegmentsText } from './segments.i18n';

const props = defineProps<{
  rhythm: RhythmModel;
  driftTip?: string | null;
}>();
const t = useSegmentsText();

const minutes = (seconds: number) => {
  const value = seconds / 60;
  return value >= 10 || Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1);
};

const toSpan = (item: RhythmStage): WorkoutFocusSpan => ({
  key: item.key,
  start: item.startMs,
  end: item.endMs,
  secondary: item.recoverySpan ?? null,
  repIndex: item.repIndex,
});

const headTitle = computed(() => (props.rhythm.mode === 'intervals' ? t.value.repsTitle : t.value.title));

const summary = computed(() => {
  const avg = props.rhythm.avgPaceSecPerKm != null ? formatPaceSeconds(props.rhythm.avgPaceSecPerKm) : null;
  const drop = props.rhythm.avgDropBpm != null ? `↓${Math.round(props.rhythm.avgDropBpm)}` : null;
  return [avg, drop].filter(Boolean).join(' · ');
});

const scrollable = computed(() => props.rhythm.items.length > 6);

const items = computed(() => props.rhythm.items.map((item) => {
  const rec = item.recoveryDetail;
  const duration = t.value.repMinutes(minutes(item.movingSeconds));
  const hrPart = item.avgHr != null ? `${item.avgHr} bpm` : '';
  const recDetail = rec
    ? `${rec.movingMs >= 60_000 ? t.value.recoveryMinutes(minutes(rec.movingMs / 1000)) : t.value.recoverySeconds(String(Math.round(rec.movingMs / 1000)))} · ${t.value.dropTitle(rec.peakHr, rec.endHr)}`
    : '';
  const driftPart = item.hasDriftOnset && props.driftTip ? props.driftTip : '';
  return {
    raw: item,
    key: item.key,
    range: item.rangeLabel,
    pace: formatPaceSeconds(item.paceSecPerKm),
    sub: props.rhythm.mode === 'intervals'
      ? (item.dropBpm != null ? `↓${item.dropBpm}` : null)
      : (item.avgHr != null ? `${item.avgHr}` : null),
    title: [item.rangeLabel ? `${item.rangeLabel} km` : '', duration, hrPart, recDetail, driftPart].filter(Boolean).join(' · '),
  };
}));
</script>

<template>
  <div class="rep-strip" role="group" :aria-label="headTitle" @pointerleave="setHoverFocusSpan(null)">
    <div class="rep-head">
      <span class="rep-title">{{ headTitle }}</span>
      <span v-if="summary" class="rep-summary">{{ summary }}</span>
    </div>
    <div :class="['rep-rail', { scrollable }]">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        :class="[
          'rep-cell',
          {
            active: workoutFocusSpan?.key === item.key,
            locked: lockedFocusKey === item.key,
          },
        ]"
        :aria-pressed="lockedFocusKey === item.key"
        :title="item.title"
        @pointerenter="setHoverFocusSpan(toSpan(item.raw))"
        @focus="setHoverFocusSpan(toSpan(item.raw))"
        @blur="setHoverFocusSpan(null)"
        @click="toggleLockedFocusSpan(toSpan(item.raw))"
      >
        <span v-if="item.range" class="rep-range">{{ item.range }}</span>
        <b>{{ item.pace }}</b>
        <span v-if="item.sub" class="rep-sub">{{ item.sub }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.rep-strip { display: grid; gap: 6px; }
.rep-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.rep-title { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.rep-summary { color: var(--muted); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; font-weight: 600; }

.rep-rail {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(72px, 1fr));
  overflow: hidden;
  border-radius: 12px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
}
.rep-rail.scrollable {
  grid-template-columns: none;
  grid-auto-flow: column;
  grid-auto-columns: minmax(70px, 1fr);
  overflow-x: auto;
  scrollbar-width: thin;
}
.rep-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  padding: 8px 6px;
  border: 0;
  background: transparent;
  color: var(--ink);
  text-align: center;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.rep-cell + .rep-cell::before {
  position: absolute;
  top: 22%;
  bottom: 22%;
  left: 0;
  width: 1px;
  content: '';
  background: var(--mat-line);
}
.rep-cell:hover,
.rep-cell.active {
  background: color-mix(in srgb, var(--pace) 13%, transparent);
}
.rep-cell.locked {
  background: color-mix(in srgb, var(--pace) 18%, transparent);
}
.rep-cell.locked::after {
  position: absolute;
  inset: auto 22% 0;
  height: 2px;
  content: '';
  border-radius: 2px 2px 0 0;
  background: var(--pace);
}
.rep-cell:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.rep-range {
  color: var(--subtle);
  font-family: 'Inter', var(--font-sans);
  font-size: var(--fs-2xs);
  font-weight: 600;
  line-height: 1.1;
}
.rep-cell b {
  color: var(--ink);
  font-family: 'Inter', var(--font-sans);
  font-size: var(--fs-md);
  font-weight: 650;
  line-height: 1.2;
}
.rep-sub {
  color: var(--muted);
  font-family: 'Inter', var(--font-sans);
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1.15;
}
.rep-cell.active .rep-sub,
.rep-cell.locked .rep-sub {
  color: var(--ink);
}
</style>

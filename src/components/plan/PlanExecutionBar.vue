<script setup lang="ts">
/**
 * 单节训练「目标心率 | 实跑均心率 | 偏差」固定宽三列对账单元。
 * 保持严肃、克制的仪器数据风格：无糖果胶囊堆砌、无失真独立比例尺滑轨，整页所有行严格落在同一条竖线上。
 */
import { computed } from 'vue';
import type { PlanExecutionRow } from '../../lib/planReconcile';
import { usePlanReconcileText } from './reconcile.i18n';

const props = defineProps<{
  row: PlanExecutionRow;
}>();

const t = usePlanReconcileText();

const targetText = computed(() => {
  const { hrLow, hrHigh } = props.row.target;
  return hrLow != null && hrHigh != null ? `${hrLow}–${hrHigh}` : '—';
});

const actualText = computed(() => {
  if (props.row.status === 'missed' || props.row.status === 'upcoming') return '—';
  return props.row.actualHr != null ? `${props.row.actualHr}` : '—';
});

const delta = computed(() => {
  const r = props.row;
  if (r.status === 'upcoming') return { text: t.value.statusUpcoming, tone: 'dim', hint: undefined };
  if (r.status === 'missed') return { text: t.value.statusMissed, tone: 'dim', hint: undefined };
  if (r.status === 'on_target') return { text: t.value.statusOnTarget, tone: 'ok', hint: undefined };
  if (r.status === 'too_hard') {
    return {
      text: t.value.statusTooHard(r.hrDeltaBpm ?? 0),
      tone: 'hot',
      hint: r.greyZone ? t.value.greyZoneHint : undefined,
    };
  }
  if (r.status === 'too_easy') return { text: t.value.statusTooEasy(r.hrDeltaBpm ?? 0), tone: 'muted', hint: undefined };
  return { text: r.durationPct != null ? `${r.durationPct}%` : t.value.statusDone, tone: 'muted', hint: undefined };
});
</script>

<template>
  <div class="exec-cols">
    <span class="c-target">{{ targetText }}</span>
    <span :class="['c-actual', { 'is-empty': actualText === '—' }]">{{ actualText }}</span>
    <span :class="['c-delta', `is-${delta.tone}`]" :title="delta.hint">{{ delta.text }}</span>
  </div>
</template>

<style scoped>
.exec-cols {
  display: grid;
  grid-template-columns: 92px 92px 132px;
  align-items: baseline;
  gap: 12px;
  width: 340px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.c-target,
.c-actual,
.c-delta {
  text-align: right;
  font-family: var(--font-num);
  font-size: var(--fs-xs);
}
.c-target { color: var(--subtle); font-weight: 500; }
.c-actual { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.c-actual.is-empty { color: var(--subtle); font-weight: 400; }
.c-delta { font-weight: 600; }
.c-delta.is-ok { color: var(--training); }
.c-delta.is-hot { color: var(--heart); }
.c-delta.is-muted { color: var(--muted); }
.c-delta.is-dim { color: var(--subtle); font-weight: 500; }
/* 窄屏没有表头，三个数排成一句，紧跟在课名下面。 */
@media (max-width: 760px) {
  .exec-cols { display: flex; flex-wrap: wrap; gap: 2px 14px; width: auto; }
}
</style>

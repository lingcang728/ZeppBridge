<script setup lang="ts">
/* 结束后心率回落（取自全天心率）。有心率图时接在心率卡底下、「你的感受」之上；没有心率图时在心率区间卡里。 */
import { useHrRecoveryText } from './hrRecovery.i18n';
import type { HeartRateRecovery } from '../../types';

defineProps<{
  recovery: HeartRateRecovery;
  /** 嵌在心率卡底部（`chart-tail` 已经画了上边线），不再自带上边线。 */
  inTail?: boolean;
}>();
const r = useHrRecoveryText();
const signed = (drop: number) => (drop >= 0 ? `−${drop}` : `+${-drop}`);
</script>

<template>
  <div :class="['hr-recovery', { 'is-tail': inTail }]">
    <p class="hr-recovery-head"><strong>{{ r.title }}</strong><span>{{ r.atEnd(String(recovery.end_bpm)) }}</span></p>
    <ul>
      <li v-for="point in recovery.after" :key="point.minutes">
        <span>{{ r.after(point.minutes) }}</span>
        <strong>{{ point.bpm }}</strong>
        <em>{{ signed(point.drop_bpm) }}</em>
      </li>
    </ul>
    <p class="hr-recovery-source">{{ r.source }}</p>
  </div>
</template>

<style scoped>
.hr-recovery { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); }
.hr-recovery.is-tail { margin-top: 0; padding-top: 0; border-top: 0; }
/* 心率卡底下后面还接着「你的感受」时，两段之间一条细线。 */
:global(.hr-recovery.is-tail + .feel-card) { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--mat-line); }
.hr-recovery-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; margin: 0 0 10px; font-size: var(--fs-sm); }
.hr-recovery-head strong { color: var(--ink); font-weight: 600; }
.hr-recovery-head span { color: var(--subtle); font-variant-numeric: tabular-nums; }
.hr-recovery ul { display: flex; flex-wrap: wrap; gap: 8px 22px; margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.hr-recovery li { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.hr-recovery li span { color: var(--muted); }
.hr-recovery li strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-weight: 600; }
.hr-recovery li em { color: var(--subtle); font-style: normal; }
.hr-recovery-source { margin: 8px 0 0; color: var(--subtle); font-size: var(--fs-2xs); }
</style>

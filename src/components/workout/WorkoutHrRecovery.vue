<script setup lang="ts">
/* 结束后心率回落（取自全天心率）。有心率图时接在心率卡底下、「你的感受」之上；没有心率图时在心率区间卡里。
   排成一串读数：结束时 → 1 分钟后 → 2 分钟后…，每格一个大数字，回落幅度是数字旁的一枚小签；来源说明收进标题的悬停提示。 */
import { computed } from 'vue';
import { useHrRecoveryText } from './hrRecovery.i18n';
import type { HeartRateRecovery } from '../../types';

defineProps<{
  recovery: HeartRateRecovery;
  /** 嵌在心率卡底部（`chart-tail` 已经画了上边线），不再自带上边线。 */
  inTail?: boolean;
}>();
const r = useHrRecoveryText();
const signed = (drop: number) => (drop >= 0 ? `−${drop}` : `+${-drop}`);
/* 「结束时」这几个字：从带数字的那句里把数字的位置抠掉，各语言的译文不用另写一条。 */
const endLabel = computed(() => r.value.atEnd('\u0001').replace('\u0001', '').trim());
</script>

<template>
  <div :class="['hr-recovery', { 'is-tail': inTail }]">
    <p class="hr-recovery-head" :title="r.source">{{ r.title }}</p>
    <ol class="steps">
      <li class="is-end">
        <span class="when">{{ endLabel }}</span>
        <span class="reading"><strong>{{ recovery.end_bpm }}</strong><small>bpm</small></span>
      </li>
      <li v-for="point in recovery.after" :key="point.minutes">
        <span class="when">{{ r.after(point.minutes) }}</span>
        <span class="reading"><strong>{{ point.bpm }}</strong><em :class="{ up: point.drop_bpm < 0 }">{{ signed(point.drop_bpm) }}</em></span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.hr-recovery { container-type: inline-size; display: grid; gap: 10px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); }
.hr-recovery.is-tail { margin-top: 0; padding-top: 0; border-top: 0; }
/* 心率卡底下后面还接着「你的感受」时，两段之间一条细线。 */
/* 选择器要比感受卡自己的 .feel-card.is-embedded（padding: 0）更具体，不然线下那一截空被吃掉，标题贴着线。 */
:global(.hr-recovery.is-tail + .feel-card.is-embedded) { margin-top: 20px; padding-top: 20px; border-top: 1px solid var(--mat-line); }
.hr-recovery-head { margin: 0; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; cursor: default; }
/* 一串读数格：等宽、凹槽底，格与格之间一个朝右的小箭头。 */
.steps { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: 18px; margin: 0; padding: 0; list-style: none; font-variant-numeric: tabular-nums; }
.steps li { position: relative; display: grid; gap: 4px; min-width: 0; padding: 10px 12px 12px; overflow: hidden; border-radius: 14px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.steps li + li::before { position: absolute; top: 50%; left: -14px; width: 8px; height: 8px; content: ''; border-top: 2px solid var(--subtle); border-right: 2px solid var(--subtle); rotate: 45deg; translate: 0 -50%; opacity: .6; }
.steps li + li { overflow: visible; }
.when { overflow: hidden; color: var(--muted); font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.reading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; min-width: 0; }
.reading strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: 22px; font-weight: 650; line-height: 1.1; }
.reading small { color: var(--subtle); font-size: var(--fs-xs); }
.reading em { padding: 1px 7px; border-radius: 999px; background: color-mix(in srgb, var(--training) 16%, transparent); color: var(--training); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xs); font-style: normal; font-weight: 650; }
.reading em.up { background: color-mix(in srgb, var(--heart) 16%, transparent); color: var(--heart); }
.is-end strong { color: var(--heart); }
@container (max-width: 420px) {
  .steps { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .steps li + li::before { display: none; }
}
</style>

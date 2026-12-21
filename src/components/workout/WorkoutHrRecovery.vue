<script setup lang="ts">
/* 结束后心率回落（取自全天心率）。有心率图时接在心率卡底下；没有心率图时在心率区间卡里。
   默认 3 卡窄态（compact）收成极紧凑的一行横条，避免首屏被视口底边截断；拉宽或全屏后展开为四格读数卡。 */
import { computed } from 'vue';
import { useHrRecoveryText } from './hrRecovery.i18n';
import type { HeartRateRecovery } from '../../types';

defineProps<{
  recovery: HeartRateRecovery;
  /** 嵌在心率卡底部（`chart-tail` 已经画了上边线），不再自带上边线。 */
  inTail?: boolean;
  /** 窄卡单行紧凑模式：避免在默认 3 卡舞台下撑出笔记本首屏。 */
  compact?: boolean;
}>();
const r = useHrRecoveryText();
const signed = (drop: number) => (drop >= 0 ? `−${drop}` : `+${-drop}`);
/* 「结束时」这几个字：从带数字的那句里把数字的位置抠掉，各语言的译文不用另写一条。 */
const endLabel = computed(() => r.value.atEnd('\u0001').replace('\u0001', '').trim());
</script>

<template>
  <div :class="['hr-recovery', { 'is-tail': inTail, 'is-compact': compact }]">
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
.hr-recovery { container-type: inline-size; display: grid; gap: 7px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.hr-recovery.is-tail { margin-top: 0; padding-top: 0; border-top: 0; }
.hr-recovery-head { margin: 0; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; cursor: default; }
.steps { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: 12px; margin: 0; padding: 0; list-style: none; font-variant-numeric: tabular-nums; }
.steps li { position: relative; display: grid; gap: 3px; min-width: 0; padding: 7px 10px 8px; overflow: hidden; border-radius: 11px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.steps li + li::before { position: absolute; top: 50%; left: -10px; width: 6px; height: 6px; content: ''; border-top: 1.6px solid var(--subtle); border-right: 1.6px solid var(--subtle); rotate: 45deg; translate: 0 -50%; opacity: .55; }
.steps li + li { overflow: visible; }
.when { overflow: hidden; color: var(--muted); font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.reading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 5px; min-width: 0; }
.reading strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: 19px; font-weight: 650; line-height: 1.1; }
.reading small { color: var(--subtle); font-size: var(--fs-xs); }
.reading em { padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--training) 16%, transparent); color: var(--training); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xs); font-style: normal; font-weight: 650; }
.reading em.up { background: color-mix(in srgb, var(--heart) 16%, transparent); color: var(--heart); }
.is-end strong { color: var(--heart); }

/* 窄卡紧凑态：单排 4 列，不折成 2×2，整块仅占 ~48px。 */
.hr-recovery.is-compact { gap: 5px; }
.hr-recovery.is-compact .hr-recovery-head { color: var(--muted); font-size: var(--fs-xs); }
.hr-recovery.is-compact .steps { gap: 6px; }
.hr-recovery.is-compact .steps li { gap: 1px; padding: 5px 7px; border-radius: 9px; }
.hr-recovery.is-compact .steps li + li::before { display: none; }
.hr-recovery.is-compact .when { font-size: 10.5px; }
.hr-recovery.is-compact .reading { gap: 2px 4px; flex-wrap: nowrap; }
.hr-recovery.is-compact .reading strong { font-size: 14px; }
.hr-recovery.is-compact .reading small { display: none; }
.hr-recovery.is-compact .reading em { padding: 0 5px; font-size: 10.5px; }

@container (max-width: 420px) {
  .hr-recovery:not(.is-compact) .steps { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hr-recovery:not(.is-compact) .steps li + li::before { display: none; }
}
</style>

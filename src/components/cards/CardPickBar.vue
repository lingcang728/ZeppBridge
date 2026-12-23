<script setup lang="ts">
/**
 * 牌桌底下那一条：挑了几张（能清空、能撤回）→ 想问什么 → 交给 AI。
 * 一直在，尺寸不变：还没挑的时候左边写怎么挑，右边两块压暗。
 * 从「交给 AI」页里打开的牌桌不问问题（那一页自己有），主按钮换成放进这次任务。
 */
import { computed } from 'vue';
import Icon from '../Icon.vue';
import RollingNumber from '../RollingNumber.vue';
import SegmentTrack from '../SegmentTrack.vue';
import { useCardsText } from './cards.i18n';

export type CardAsk = 'pattern' | 'compare' | 'why' | 'own';
const props = defineProps<{ groups: boolean; count: number; summary: string | null; undoable: boolean; inTask: boolean; ask: CardAsk; busy: boolean }>();
const emit = defineEmits<{ clear: []; undo: []; go: []; 'update:ask': [CardAsk] }>();
const t = useCardsText();
const asks = computed(() => ([
  { value: 'pattern' as const, label: t.value.askPattern, title: t.value.askPatternFull },
  { value: 'compare' as const, label: t.value.askCompare, title: t.value.askCompareFull },
  { value: 'why' as const, label: t.value.askWhy, title: t.value.askWhyFull },
  { value: 'own' as const, label: t.value.askOwn, title: t.value.askOwnFull },
]));
const full = computed(() => asks.value.find((one) => one.value === props.ask)?.title);
</script>

<template>
  <div :class="['pick-bar', { idle: !count, 'in-task': inTask }]">
    <div class="picked" role="status">
      <Transition name="bar-swap" mode="out-in">
        <span v-if="count" key="n" class="picked-count"><span>{{ t.barPicked }}</span><strong><RollingNumber :value="String(count)" /></strong></span>
        <span v-else :key="groups ? 'hint-g' : 'hint'" class="picked-hint">{{ groups ? t.barHintGroups : t.barHint }}</span>
      </Transition>
      <small v-if="summary">{{ summary }}</small>
    </div>
    <Transition name="bar-swap" mode="out-in">
      <button v-if="count" key="clear" type="button" class="bar-quiet" @click="emit('clear')"><Icon name="trash" :size="14" />{{ t.boxClear }}</button>
      <button v-else-if="undoable" key="undo" type="button" class="bar-quiet" @click="emit('undo')"><Icon name="undo" :size="14" />{{ t.barUndo }}</button>
      <span v-else key="none" class="bar-quiet ghost" aria-hidden="true"></span>
    </Transition>
    <div v-if="!inTask" class="ask">
      <SegmentTrack fill compact :items="asks" :model-value="ask" :disabled="!count" :aria-label="t.barAsk" @update:model-value="emit('update:ask', $event)" />
      <small>{{ full }}</small>
    </div>
    <button type="button" class="bar-go" :disabled="!count || busy" @click="emit('go')">{{ inTask ? t.boxPour : t.barGo }}<Icon name="arrow-right" :size="16" /></button>
  </div>
</template>

<style scoped>
/* 问法那一栏至少放得下四个字样；左边的说明长了就折行，不往右挤。 */
.pick-bar { display: grid; grid-template-columns: minmax(116px, 1fr) auto minmax(min-content, 2.5fr) auto; align-items: center; gap: 16px; width: min(860px, 100%); margin-inline: auto; padding: 12px 14px 12px 22px;
  border-radius: 26px; background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.pick-bar.in-task { grid-template-columns: minmax(0, 1fr) auto auto; width: min(520px, 100%); }
.picked { display: grid; min-width: 0; min-height: 40px; align-content: center; }
.picked-count { display: inline-flex; align-items: baseline; gap: 8px; color: var(--muted); font-size: var(--fs-sm); }
.picked-count strong { color: var(--ink); font-size: var(--fs-3xl); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.1; }
.picked-hint { color: var(--muted); font-size: var(--fs-sm); line-height: 1.35; text-wrap: balance; }
.picked small { max-width: 100%; overflow: hidden; color: var(--subtle); font-size: var(--fs-2xs); text-overflow: ellipsis; white-space: nowrap; }
.bar-quiet { display: inline-flex; min-width: 76px; height: 36px; align-items: center; justify-content: center; gap: 6px; padding: 0 12px; border: 0; border-radius: 999px; background: var(--mat-inset);
  color: var(--muted); font: inherit; font-size: var(--fs-xs); white-space: nowrap; cursor: pointer; transition: color var(--dur-base) ease, background var(--dur-base) ease; }
.bar-quiet:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); color: var(--ink); }
.bar-quiet.ghost { visibility: hidden; }
.ask { display: grid; gap: 5px; min-width: 0; transition: opacity var(--dur-base) ease; }
.ask small { width: 0; min-width: 100%; box-sizing: border-box; overflow: hidden; padding-inline: 10px; color: var(--subtle); font-size: var(--fs-2xs); text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.idle .ask { opacity: .45; }
.bar-go { display: inline-flex; height: 48px; align-items: center; justify-content: center; gap: 8px; padding: 0 20px 0 24px; border: 0; border-radius: 999px; background: var(--accent);
  color: var(--accent-ink, #10140a); font: inherit; font-size: var(--fs-md); font-weight: 700; white-space: nowrap; cursor: pointer; transition: opacity var(--dur-base) ease, scale 160ms ease; }
.bar-go:active { scale: .97; }
.bar-go:disabled { opacity: .35; cursor: default; }
.bar-quiet:focus-visible, .bar-go:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.bar-swap-enter-active, .bar-swap-leave-active { transition: opacity 140ms ease, translate 180ms ease; }
.bar-swap-enter-from { opacity: 0; translate: 0 4px; }
.bar-swap-leave-to { opacity: 0; translate: 0 -4px; }
/* 清空 / 撤回还没出来时，说明借用那块空位；各栏固定在自己那一列，挑牌前后不挪。 */
@media (min-width: 961px) {
  .pick-bar:not(.in-task) > * { grid-row: 1; }
  .pick-bar:not(.in-task) > .bar-quiet { grid-column: 2; }
  .pick-bar:not(.in-task) > .ask { grid-column: 3; }
  .pick-bar:not(.in-task) > .bar-go { grid-column: 4; }
  .pick-bar:not(.in-task) > .picked { grid-column: 1; }
  .pick-bar:not(.in-task) > .picked:has(+ .ghost) { grid-column: 1 / 3; }
}
@media (max-width: 960px) {
  .pick-bar { grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px 12px; padding: 14px; }
  .picked { padding-left: 6px; }
  .ask { grid-row: 1; grid-column: 1 / -1; }
}
@media (max-width: 480px) {
  .pick-bar { grid-template-columns: minmax(0, 1fr) auto; }
  .pick-bar.in-task { grid-template-columns: minmax(0, 1fr) auto; }
  .bar-go { grid-column: 1 / -1; }
}
@media (prefers-reduced-motion: reduce) { .bar-swap-enter-active, .bar-swap-leave-active { transition-duration: 1ms; } }
</style>

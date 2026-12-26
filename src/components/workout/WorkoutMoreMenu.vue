<script setup lang="ts">
/**
 * 运动详情右上角的「⋯」：除了「问 AI」，作用于这一条运动的动作全在这里，各张卡上不再各摆各的按钮。
 * 三组：看图（和另一次对照、固定纵轴、复原布局）、改这条记录（类型、重取、换 .fit、裁剪）、其他（写信、隐藏）。
 * 「和另一次对照」在同一块浮层里换成候选列表，不再开第二层。
 */
import { computed, ref } from 'vue';
import GlassPopover from '../GlassPopover.vue';
import GlassSwitch from '../GlassSwitch.vue';
import Icon, { type IconName } from '../Icon.vue';
import WorkoutTools from '../WorkoutTools.vue';
import TypePicker from './TypePicker.vue';
import type { OverlayPeer } from '../../composables/useWorkoutOverlay';
import type { WorkoutMetrics } from '../../composables/useWorkoutDetail';
import { isTauri } from '../../composables/useTauriApi';
import { openAuthorCompose, prefetchAuthorCompose } from '../../composables/useAuthorCompose';
import { axisFixed, setAxisFixed, type FixedAxisKey } from '../../lib/chartAxisMode';
import { formatDistance } from '../../lib/format';
import { intlLocale, useMessages } from '../../i18n';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';
import { useSampleText } from '../letters/sample.i18n';
import { useCompareText } from './compare.i18n';
import { stageMessages } from './stage/stage.i18n';
import { trimMessages } from './trim.i18n';

const props = defineProps<{
  workout: WorkoutMetrics;
  /** 现在算哪种运动（纠正过就是纠正后的）。 */
  sport: string;
  typeItems: { value: string; label: string }[];
  typeBusy: boolean;
  peers: OverlayPeer[];
  activePeerId: string | null;
  /** 这一场有哪几张能固定纵轴的图；一张都没有就不出那一行。 */
  axisKeys: FixedAxisKey[];
  /** 换过 .fit 了。 */
  replaced: boolean;
  /** 重取 / 换文件 / 裁剪正在进行。 */
  busy: boolean;
  /** 有逐点记录才谈得上裁剪。 */
  trimmable: boolean;
}>();
const emit = defineEmits<{
  type: [value: string]; compare: [workoutId: string | null]; reset: []; refetch: []; replaceFit: []; restoreFit: [];
  trim: [origin: HTMLElement]; undoTrim: []; changed: [hidden: boolean | null];
}>();
const t = useMessages(workoutDetailMessages);
const ct = useCompareText();
const st = useMessages(stageMessages);
const tt = useMessages(trimMessages);
const sample = useSampleText();

const open = ref(false);
const page = ref<'main' | 'compare'>('main');
const button = ref<HTMLElement | null>(null);
const pop = ref<InstanceType<typeof GlassPopover> | null>(null);
const picker = ref<InstanceType<typeof TypePicker> | null>(null);
const desktop = isTauri();
const show = () => { page.value = 'main'; open.value = true; };
/** 先收回「⋯」再动手：后面开的窗口从「⋯」长出来，不叠在浮层上。 */
const run = async (action: () => void) => {
  await pop.value?.close();
  action();
};

const pinned = computed(() => props.axisKeys.length > 0 && props.axisKeys.every(axisFixed));
const pinAxes = (on: boolean) => { for (const key of props.axisKeys) setAxisFixed(key, on); };
const shortDate = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));
const comparing = computed(() => props.peers.find((peer) => peer.workoutId === props.activePeerId) ?? null);

const records = computed(() => {
  const rows: { key: string; label: string; icon: IconName; hint?: string; go: () => void }[] = [];
  if (desktop) {
    if (props.workout.zepp_source && props.workout.type_source !== 'imported') rows.push({ key: 'refetch', label: t.value.refetch, icon: 'cloud', hint: t.value.refetchHint, go: () => emit('refetch') });
    rows.push({ key: 'fit', label: props.replaced ? t.value.fitReplaceAgain : t.value.fitReplace, icon: 'file', go: () => emit('replaceFit') });
    if (props.replaced) rows.push({ key: 'fit-back', label: t.value.fitRestore, icon: 'undo', go: () => emit('restoreFit') });
    if (props.workout.local_trim) rows.push({ key: 'trim-back', label: tt.value.undo, icon: 'undo', go: () => emit('undoTrim') });
    else if (props.trimmable) rows.push({ key: 'trim', label: tt.value.action, icon: 'scissors', go: () => { if (button.value) emit('trim', button.value); } });
  }
  return rows;
});
const write = () => { if (button.value) openAuthorCompose(button.value, { sampleWorkoutId: props.workout.workout_id }); };
</script>

<template>
  <button ref="button" type="button" class="pill-button more" aria-haspopup="dialog" :aria-expanded="open" :aria-label="t.more" :title="t.more" @click="show"><Icon name="dots" :size="18" /></button>
  <TypePicker ref="picker" bare :model-value="workout.user_override || ''" :items="typeItems" :disabled="typeBusy" :label="t.correctionAria" @update:model-value="emit('type', $event)" />
  <GlassPopover v-if="open" ref="pop" :anchor="button" labelledby="workout-more-title" :width="310" @close="open = false">
    <h2 id="workout-more-title" class="sr-only">{{ t.more }}</h2>
    <Transition name="more-page" mode="out-in">
      <div v-if="page === 'main'" key="main" class="more-list" data-pop-item>
        <button v-if="peers.length" type="button" class="more-row" @click="page = 'compare'">
          <Icon name="bars" :size="17" /><span>{{ t.menuCompare }}</span><small v-if="comparing">{{ shortDate(comparing.startTime) }}</small><Icon name="chevron-right" :size="14" class="more-go" />
        </button>
        <div v-if="axisKeys.length" class="more-row is-switch">
          <Icon name="lock" :size="17" /><span>{{ t.axisFixed }}<small class="more-note">{{ t.axisNote }}</small></span>
          <GlassSwitch :model-value="pinned" :aria-label="t.axisFixed" @update:model-value="pinAxes" />
        </div>
        <button type="button" class="more-row" @click="run(() => emit('reset'))"><Icon name="grid" :size="17" /><span>{{ st.reset }}</span></button>
        <hr />
        <button type="button" class="more-row" :disabled="typeBusy" @click="run(() => picker?.show())"><Icon name="activity" :size="17" /><span>{{ t.menuType }}</span><small>{{ sport }}</small></button>
        <button v-for="row in records" :key="row.key" type="button" class="more-row" :disabled="busy" :title="row.hint" @click="run(row.go)"><Icon :name="row.icon" :size="17" /><span>{{ row.label }}</span></button>
        <hr />
        <button type="button" class="more-row" :title="sample.writeAuthorHint" @pointerenter="prefetchAuthorCompose" @focus="prefetchAuthorCompose" @click="run(write)"><Icon name="mail" :size="17" /><span>{{ sample.writeAuthor }}</span></button>
        <WorkoutTools single :ids="[workout.workout_id]" @changed="emit('changed', $event)" />
      </div>
      <div v-else key="compare" class="more-list">
        <button type="button" class="more-row more-back" @click="page = 'main'"><Icon name="arrow-left" :size="16" /><span>{{ t.menuCompare }}</span></button>
        <button v-for="peer in peers" :key="peer.workoutId" type="button" :class="['more-row', 'more-peer', { active: activePeerId === peer.workoutId }]" @click="run(() => emit('compare', peer.workoutId))">
          <time>{{ shortDate(peer.startTime) }}</time><span>{{ peer.title }}</span>
          <small><template v-if="peer.distanceM">{{ formatDistance(peer.distanceM) }}</template><template v-if="peer.avgHr"> · {{ peer.avgHr }} bpm</template></small>
        </button>
        <button v-if="activePeerId" type="button" class="more-row" @click="run(() => emit('compare', null))"><Icon name="x" :size="16" /><span>{{ ct.overlayExit }}</span></button>
      </div>
    </Transition>
  </GlassPopover>
</template>

<style scoped src="../moreMenu.css"></style>
<style scoped>
.more { justify-content: center; width: 34px; padding: 0; }
.more > svg:first-child { color: var(--ink); }
.more-list :deep(.is-single) { display: grid; }
.more-list :deep(.is-single > button) { display: flex; align-items: center; gap: 11px; box-sizing: border-box; width: 100%; min-height: 38px; padding: 7px 10px; border: 0; border-radius: 11px;
  background: transparent; box-shadow: none; color: var(--ink); font: inherit; font-size: var(--fs-sm); font-weight: 500; text-align: start; white-space: normal; cursor: pointer; transition: background .15s ease; }
.more-list :deep(.is-single > button:hover) { background: color-mix(in srgb, var(--ink) 8%, transparent); filter: none; }
.more-list :deep(.is-single > button:focus-visible) { outline: 2px solid var(--focus); outline-offset: -2px; }
.more-list :deep(.is-single > button > svg) { flex: none; color: var(--muted); }
.more-row .more-note { display: block; max-width: none; margin-top: 1px; }
.more-row.is-switch { cursor: default; }
.more-peer time { flex: none; min-width: 38px; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.more-peer small { max-width: none; white-space: nowrap; }
.more-peer > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more-peer.active { background: color-mix(in srgb, var(--accent) 14%, transparent); }
</style>

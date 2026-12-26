<script setup lang="ts">
/* 力量训练录入，三步：找动作 → 一组一组地记 → 核对时间存下。往回走时内容从另一边进来。
 * 草稿按天留着（strength/useStrengthDraft.ts），关掉弹层再打开接着记。 */
import ObjectArt from '../art/ObjectArt.vue';
import { computed, inject, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import Icon from '../Icon.vue';
import { tauriApi, toUserMessage } from '../../composables/useTauriApi';
import { useSyncController } from '../../composables/useSyncController';
import { lessMotion } from '../../lib/motion/lessMotion';
import { forgetReads } from '../../lib/readCache';
import { targetSets, toLogSets, type DraftExercise } from '../../lib/strength/logDraft';
import type { StrengthExercise } from '../../types/strengthLog';
import PanelHead from './daily/PanelHead.vue';
import Swap from './daily/Swap.vue';
import UndoButton from './daily/UndoButton.vue';
import { useDailyText } from './daily/daily.i18n';
import ExerciseGlyph from './strength/ExerciseGlyph.vue';
import FindView from './strength/FindView.vue';
import FinishView from './strength/FinishView.vue';
import SetCard from './strength/SetCard.vue';
import { PANEL_SWAP } from './usePanelStage';
import { useExerciseText } from './strength/useExerciseText';
import { useStrengthDraft } from './strength/useStrengthDraft';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const { t, nameOf } = useExerciseText();
const daily = useDailyText();
const { markDataChanged } = useSyncController();
const store = useStrengthDraft();
const { draft, active, totalSets, canUndo } = store;

const finishing = ref(false);
/** 练到一半又在找动作：从「添加动作」过去的（add），还是一层层往回退到的（back）。 */
const finding = ref<false | 'add' | 'back'>(false);
const savedId = ref<number | null>(null);

watch(() => props.date, (next) => { store.openDay(next); finishing.value = finding.value = false; savedId.value = null; void store.loadDay(); }, { immediate: true });
onMounted(() => { void store.loadPicker(); void store.loadTemplates(); });

const started = computed(() => draft.value.exercises.length > 0);
const step = computed(() => (!started.value || finding.value ? 0 : finishing.value ? 2 : 1));
const place = computed(() => draft.value.exercises.findIndex((one) => one.uid === active.value?.uid));
/** 刚才这一下是不是往回走。 */
const stepBack = ref(false);
const itemBack = ref(false);
watch(step, (next, last) => { stepBack.value = next < last; }, { flush: 'sync' });
watch(place, (next, last) => { itemBack.value = next < last; }, { flush: 'sync' });

/* 三步之间：下一步从点的那一块长出来，返回缩回它。 */
const root = useTemplateRef<HTMLElement>('root');
const swapPanel = inject(PANEL_SWAP, null);
const carried = ref(false);
let trip = 0;
/** 刚点的那一颗；用键盘挑的就是列表里亮着的那行。 */
let touched: HTMLElement | null = null;
const touch = (event: Event) => { touched = event.type === 'click' ? (event.target as HTMLElement).closest('button') : null; };
const through = async (door: string, into: boolean, spot: string, change: () => unknown) => {
  const from = into ? touched : null;
  if (!swapPanel) { await change(); return; }
  const mine = ++trip;
  carried.value = true;
  await swapPanel(change, { panel: `strength-${door}`, into, spot: () => (from?.isConnected ? from : root.value?.querySelector<HTMLElement>(spot) ?? null) });
  if (mine === trip) carried.value = false;
};
const pick = (exercise: StrengthExercise) => through('pick', true, '[role="option"][data-active="true"]', () => { store.addExercise(exercise); finding.value = false; });
const add = () => through('add', true, '[data-door="add"]', () => { finding.value = 'add'; });
const resume = () => through('resume', true, '[data-door="resume"]', () => { finding.value = false; });
/** 窄处动作列表在下面，换过去要把记这一组的地方带回眼前。 */
const open = (item: DraftExercise, event: MouseEvent) => {
  draft.value.activeUid = item.uid;
  (event.currentTarget as HTMLElement).closest('.session')?.scrollTo({ top: 0, behavior: lessMotion() ? 'auto' : 'smooth' });
};
/** 做了几组、计划还剩几组：一组一格。 */
const wanted = (item: DraftExercise) => (draft.value.logId === null ? targetSets(item) : item.sets.length);
const pips = (item: DraftExercise) => Math.max(item.sets.length, wanted(item));
/** 这个动作做满以后去哪：后面还没做满的动作，转一圈都做满了就收尾。 */
const onward = computed(() => {
  const list = draft.value.exercises;
  return [...list.slice(place.value + 1), ...list.slice(0, Math.max(0, place.value))].find((item) => item.sets.length < wanted(item)) ?? null;
});
/** 大按钮已经是「结束训练」了，右上角那个就收起来，不摆两个一样的。 */
const full = ref(false);
const closing = computed(() => full.value && !onward.value);
const goOn = () => { if (onward.value) draft.value.activeUid = onward.value.uid; else finish(); };

/* 计时：今天边练边记才有。 */
const now = ref(Date.now());
const ticker = window.setInterval(() => { now.value = Date.now(); }, 1000);
onBeforeUnmount(() => { window.clearInterval(ticker); });
const elapsed = computed(() => {
  if (!draft.value.startedAt) return '';
  const seconds = Math.max(0, Math.floor((now.value - Date.parse(draft.value.startedAt)) / 1000));
  if (seconds >= 6 * 3600) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
});

const busy = ref(false);
const error = ref('');
const changed = () => { forgetReads('strength_overview:'); markDataChanged(); emit('saved'); void store.loadPicker(); };
const save = async (span: { start: string; end: string }) => {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const log = await tauriApi.strengthLogSave({ id: draft.value.logId, start_time: span.start, end_time: span.end, sets: draft.value.exercises.flatMap((item) => toLogSets(item)) });
    store.reset();
    await store.loadDay();
    void through('saved', false, '.entry.fresh', () => { savedId.value = log.id; finishing.value = false; });
    changed();
  } catch (cause) { error.value = toUserMessage(cause, t.value.failed); } finally { busy.value = false; }
};
/** 结束训练：右上角那颗，或者做满以后的大按钮。 */
const DOOR_FINISH = '[data-door="finish"], .act .primary';
const finish = () => through('finish', true, DOOR_FINISH, () => { error.value = ''; finishing.value = true; });
const back = () => {
  if (started.value && finding.value === 'add') void through('add', false, '[data-door="add"]', () => { finding.value = false; });
  else if (started.value && finding.value === 'back') emit('back');
  else if (finishing.value) void through('finish', false, DOOR_FINISH, () => { finishing.value = false; });
  else if (draft.value.logId !== null) store.reset();
  else if (started.value) void through('resume', false, '[data-door="resume"]', () => { finding.value = 'back'; });
  else emit('back');
};
</script>

<template>
  <div ref="root" class="strength-panel" @click.capture="touch" @keydown.capture="touch">
    <PanelHead :title="t.title" :back="t.back" @back="back">
      <template v-if="step === 1">
        <UndoButton :label="daily.undo" :show="canUndo" @undo="store.undo" />
        <span v-if="elapsed" class="clock" role="timer"><ObjectArt name="body-aerobic" :size="24" flat />{{ elapsed }}</span>
        <button v-if="!closing" type="button" class="pill-button finish" data-door="finish" :disabled="!totalSets" @click="finish">{{ draft.logId === null ? t.finish : t.review }}</button>
      </template>
    </PanelHead>
    <Swap :id="step" :back="stepBack" :cut="carried" class="steps">
      <FindView v-if="step === 0" :adding="started" :resume="finding === 'back' ? active : null" :saved-id="savedId" @pick="pick" @resume="resume" @changed="changed" />
      <div v-else-if="step === 1" class="session">
        <Swap v-if="active" :id="active.uid" :back="itemBack" class="stage"><SetCard :item="active" :onward="onward ? t.nextUp(nameOf(onward.exercise)) : draft.logId === null ? t.finish : t.review" @onward="goOn" @full="full = $event" /></Swap>
        <TransitionGroup tag="div" name="item" class="rail">
          <button v-for="item in draft.exercises" :key="item.uid" type="button" :class="['item', { on: item === active }]" :aria-pressed="item === active" @click="open(item, $event)">
            <ExerciseGlyph :exercise="item.exercise" :name="nameOf(item.exercise)" :size="46" />
            <span>{{ nameOf(item.exercise) }}<span v-if="pips(item)" class="pips" role="img" :aria-label="t.setsOf(item.sets.length, pips(item))"><i v-for="n in pips(item)" :key="n" :class="{ done: n <= item.sets.length }" /></span></span>
          </button>
          <button key="add" type="button" class="item add" data-door="add" @click="add"><span class="plus"><Icon name="plus" :size="20" /></span><span>{{ t.add }}</span></button>
        </TransitionGroup>
      </div>
      <FinishView v-else :busy="busy" :error="error" @save="save" />
    </Swap>
  </div>
</template>

<style scoped>
/* 整块定高：三步之间、动作之间换来换去，弹层都不跳。 */
.strength-panel { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 16px; min-width: 0; height: min(620px, calc(100vh / var(--ui-scale, 1) - 84px)); user-select: none; }
.clock { display: inline-flex; align-items: center; gap: 7px; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.clock > svg { color: var(--muted); }
.finish { min-height: 38px; }
.steps { grid-template-rows: minmax(0, 1fr); min-height: 0; }
.steps > :deep(.swap-in) { height: 100%; min-height: 0; }
.session { display: grid; grid-template-columns: minmax(0, 13fr) minmax(0, 9fr); gap: 28px; height: 100%; min-height: 0; }
.stage, .rail { margin: -4px; padding: 4px; overflow: hidden auto; overscroll-behavior: contain; }
.rail { position: relative; display: grid; align-content: start; gap: 8px; min-width: 0; }
.item { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; min-height: 66px; padding: 9px 12px; border: 0; border-radius: 20px; background: transparent; color: var(--muted); font: 700 var(--fs-sm) / 1.3 var(--font-sans); text-align: start; cursor: pointer; transition: background var(--dur-base) ease, color var(--dur-base) ease; }
.item > span:last-child { display: grid; gap: 7px; min-width: 0; overflow-wrap: anywhere; }
.item:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.item.on { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); }
.item:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.pips { display: flex; flex-wrap: wrap; gap: 4px; }
.pips i { width: 18px; height: 6px; border-radius: 3px; background: color-mix(in srgb, var(--ink) 16%, transparent); transition: background var(--dur-std) ease; }
.pips .done { background: var(--accent); }
.plus { display: grid; width: 46px; height: 46px; flex: none; place-items: center; border-radius: 14px; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--accent); }
.item-enter-active, .item-move { transition: opacity 240ms ease, transform 360ms var(--ease-out); }
.item-leave-active { position: absolute; transition: opacity 160ms ease; }
.item-enter-from, .item-leave-to { opacity: 0; }
@media (max-width: 760px) {
  .session { grid-template-columns: minmax(0, 1fr); align-content: start; overflow: hidden auto; }
  .stage, .rail { margin: 0; padding: 0; overflow: visible; }
  .clock { display: none; }
}
@media (prefers-reduced-motion: reduce) { .item-enter-active, .item-leave-active, .item-move { transition: none; } }
</style>

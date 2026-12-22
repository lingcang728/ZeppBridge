<script setup lang="ts">
/* 力量训练录入：左边人体图，右边依次是开头（模板、最近做过）、正在记的动作、选动作、核对时间。
 * 草稿按天留着（strength/useStrengthDraft.ts），关掉弹层再打开接着记。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import FoldTransition from '../FoldTransition.vue';
import { tauriApi, toUserMessage } from '../../composables/useTauriApi';
import { useSyncController } from '../../composables/useSyncController';
import { keyDone } from '../../lib/ime';
import { forgetReads } from '../../lib/readCache';
import { MUSCLE_GROUPS, muscleRoles, toLogSets, toTemplate, type DraftExercise } from '../../lib/strength/logDraft';
import type { StrengthExercise } from '../../types/strengthLog';
import { PANEL_TITLE_ID } from './panels';
import ExercisePicker from './strength/ExercisePicker.vue';
import ExerciseRow from './strength/ExerciseRow.vue';
import FinishView from './strength/FinishView.vue';
import MuscleFigure from './strength/MuscleFigure.vue';
import MuscleView from './strength/MuscleView.vue';
import SetCard from './strength/SetCard.vue';
import StartView from './strength/StartView.vue';
import { useExerciseText } from './strength/useExerciseText';
import { useStrengthDraft } from './strength/useStrengthDraft';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const { t, nameOf, muscleOf, setText } = useExerciseText();
const { markDataChanged } = useSyncController();
const store = useStrengthDraft();
const { draft, active, totalSets, templates } = store;

type View = 'main' | 'pick' | 'finish';
const view = ref<View>('main');
const muscle = ref<string | null>(null);
const savedId = ref<number | null>(null);

watch(() => props.date, (next) => { store.openDay(next); view.value = 'main'; muscle.value = null; savedId.value = null; void store.loadDay(); }, { immediate: true });
onMounted(() => { void store.loadPicker(); void store.loadTemplates(); });

/** 练的时候按计划标部位；到核对时间那一步，没做的动作不算练到。 */
const shown = computed(() => (view.value === 'finish' ? draft.value.exercises.filter((item) => item.sets.length > 0) : draft.value.exercises));
const started = computed(() => draft.value.exercises.length > 0);
const others = computed(() => draft.value.exercises.filter((one) => one.uid !== active.value?.uid));
/** 右边此刻是哪一块：换块时淡入淡出，也让滚动位置各归各的。 */
const face = computed(() => {
  if (view.value !== 'main') return view.value;
  if (muscle.value) return 'muscle';
  return started.value ? 'session' : 'start';
});

const pick = (exercise: StrengthExercise) => { store.addExercise(exercise); muscle.value = null; view.value = 'main'; };
const open = (item: DraftExercise) => { draft.value.activeUid = item.uid; muscle.value = null; };
const tailOf = (item: DraftExercise) => {
  if (item.planned && item.sets.length < item.plan.length) return t.value.setsOf(item.sets.length, item.plan.length);
  if (!item.sets.length) return '';
  const first = item.sets[0]!;
  const same = first.seconds !== null && item.sets.every((set) => set.seconds === first.seconds && set.weight === null);
  return same ? `${item.sets.length} × ${setText(first, item.unit, item.exercise)}` : t.value.sets(item.sets.length);
};

/* 计时：今天边练边记才有。 */
const now = ref(Date.now());
const ticker = window.setInterval(() => { now.value = Date.now(); }, 1000);
onBeforeUnmount(() => { window.clearInterval(ticker); window.clearTimeout(savedTimer); });
const elapsed = computed(() => {
  if (!draft.value.startedAt) return '';
  const seconds = Math.max(0, Math.floor((now.value - Date.parse(draft.value.startedAt)) / 1000));
  if (seconds >= 6 * 3600) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
});

/* 存为模板：默认用这次练到的部位起名；从模板来的、名字没改就是更新那一个。 */
const naming = ref(false);
const templateName = ref('');
/** 刚存好：按钮上报一声，过一会儿变回来。 */
const templateSaved = ref(false);
let savedTimer = 0;
const templateError = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
const updating = computed(() => draft.value.template && draft.value.template.name === templateName.value.trim() && templates.value.some((one) => one.id === draft.value.template?.id) ? draft.value.template.id : null);
const nameTemplate = () => {
  naming.value = !naming.value;
  templateError.value = '';
  if (!naming.value) return;
  const roles = muscleRoles(draft.value.exercises);
  templateName.value = draft.value.template?.name ?? MUSCLE_GROUPS.filter((group) => roles.get(group) === 'primary').slice(0, 3).map(muscleOf).join(' · ');
  void nextTick(() => nameInput.value?.select());
};
const busy = ref(false);
const saveTemplate = async () => {
  const name = templateName.value.trim();
  if (busy.value || !name) return;
  busy.value = true; templateError.value = '';
  try {
    const id = await tauriApi.strengthTemplateSave(updating.value, name, toTemplate(draft.value.exercises));
    draft.value.template = { id, name };
    await store.loadTemplates();
    naming.value = false; templateSaved.value = true;
    window.clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => { templateSaved.value = false; }, 2500);
  } catch (cause) { templateError.value = toUserMessage(cause, t.value.failed); } finally { busy.value = false; }
};
watch(started, (is) => { if (!is) naming.value = false; });

const error = ref('');
const changed = () => { forgetReads('strength_overview:'); markDataChanged(); emit('saved'); void store.loadPicker(); };
const save = async (span: { start: string; end: string }) => {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const log = await tauriApi.strengthLogSave({ id: draft.value.logId, start_time: span.start, end_time: span.end, sets: draft.value.exercises.flatMap((item) => toLogSets(item)) });
    store.reset();
    await store.loadDay();
    savedId.value = log.id; view.value = 'main'; muscle.value = null;
    changed();
  } catch (cause) { error.value = toUserMessage(cause, t.value.failed); } finally { busy.value = false; }
};
const finish = () => { error.value = ''; muscle.value = null; view.value = 'finish'; };
const back = () => {
  if (view.value !== 'main') view.value = 'main';
  else if (muscle.value) muscle.value = null;
  else if (draft.value.logId !== null) store.reset();
  else emit('back');
};
/** 核对时间时点人体图：回到动作那边再筛。 */
const setMuscle = (next: string | null) => { muscle.value = next; if (view.value === 'finish') view.value = 'main'; };
</script>

<template>
  <div class="strength-panel">
    <header class="top">
      <button type="button" class="back" :aria-label="t.back" @click="back"><Icon name="arrow-left" :size="20" /></button>
      <h2 :id="PANEL_TITLE_ID">{{ t.title }}</h2>
      <span v-if="elapsed" class="clock" role="timer"><Icon name="clock" :size="17" />{{ elapsed }}</span>
      <button v-if="started" type="button" class="pill-button quiet" :aria-expanded="naming" @click="nameTemplate"><Icon v-if="templateSaved" name="check" :size="14" /><span role="status">{{ templateSaved ? t.templateSaved : t.saveTemplate }}</span></button>
    </header>
    <FoldTransition>
      <form v-if="naming" class="naming" @submit.prevent="saveTemplate">
        <input ref="nameInput" v-model="templateName" type="text" maxlength="60" autocomplete="off" :placeholder="t.templateName" :aria-label="t.templateName" @keydown.enter="keyDone($event, saveTemplate)" />
        <button type="submit" class="pill-button" :disabled="busy || !templateName.trim()">{{ updating === null ? t.save : t.updateTemplate }}</button>
        <p v-if="templateError" class="bad" role="alert">{{ templateError }}</p>
      </form>
    </FoldTransition>

    <div class="columns">
      <MuscleFigure :exercises="shown" :model-value="muscle" @update:model-value="setMuscle" />
      <Transition name="face" mode="out-in">
        <div :key="face" :class="['side', `is-${face}`]">
          <ExercisePicker v-if="face === 'pick'" :muscle="muscle" @pick="pick" />
          <FinishView v-else-if="face === 'finish'" :busy="busy" :error="error" @save="save" @cancel="view = 'main'" />
          <MuscleView v-else-if="face === 'muscle' && muscle" :muscle="muscle" @pick="pick" @open="open" @all="view = 'pick'" @clear="muscle = null" />
          <StartView v-else-if="face === 'start'" :saved-id="savedId" @pick="pick" @add="view = 'pick'" @changed="changed" />
          <template v-else>
            <SetCard v-if="active" :key="active.uid" :item="active" @remove="store.removeExercise(active)" />
            <ExerciseRow v-for="item in others" :key="item.uid" :exercise="item.exercise" :name="nameOf(item.exercise)" marked @press="open(item)">
              <span>{{ tailOf(item) }}</span><Icon name="chevron-right" :size="16" />
            </ExerciseRow>
          </template>
        </div>
      </Transition>
    </div>
    <footer v-if="view === 'main'" class="bottom">
      <button type="button" class="pill-button add-exercise" @click="view = 'pick'"><Icon name="plus" :size="16" />{{ t.add }}</button>
      <button v-if="started" type="button" class="button button-primary" :disabled="!totalSets" @click="finish">{{ draft.logId === null ? t.finish : t.review }}</button>
    </footer>
  </div>
</template>

<style scoped>
/* 整块定高：换到选动作、核对时间，或者展开起名那一行，弹层都不跳。 */
.strength-panel { display: flex; flex-direction: column; gap: 14px; min-width: 0; height: min(690px, calc(100vh / var(--ui-scale, 1) - 84px)); min-height: 440px; }
.top { display: flex; align-items: center; gap: 12px; min-width: 0; }
.top h2 { flex: 1; min-width: 0; margin: 0; font-size: var(--fs-xl); font-weight: 600; }
.back { display: grid; flex: none; place-items: center; width: 36px; height: 36px; margin-inline-start: -6px; border: 0; border-radius: 50%; background: transparent; color: var(--ink); cursor: pointer; }
.back:hover { background: var(--glass-press); }
.back:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.clock { display: inline-flex; align-items: center; gap: 7px; color: var(--ink); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.clock > svg { color: var(--muted); }
.naming { display: flex; flex-wrap: wrap; flex: none; gap: 8px; }
.naming input { flex: 1; min-width: 0; min-height: 40px; padding: 0 14px; border: 0; border-radius: 14px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); color: var(--ink); font: inherit; font-size: var(--fs-sm); outline: none; }
.naming input:focus { box-shadow: var(--cap-track-shadow), 0 0 0 2px var(--focus); }
.bad { flex: 1 0 100%; margin: 0; color: var(--warning); font-size: var(--fs-xs); }
/* 两栏一样高，右边自己滚：人体图一直看得见。 */
.columns { display: grid; grid-template-columns: minmax(0, 11fr) minmax(0, 13fr); grid-template-rows: minmax(0, 1fr); flex: 1; gap: 28px; min-height: 0; }
.side { display: grid; grid-auto-rows: max-content; align-content: start; gap: 8px; min-width: 0; min-height: 0; margin: -4px; padding: 4px; overflow-y: auto; overscroll-behavior: contain; }
.side.is-pick { align-content: stretch; grid-template-rows: minmax(0, 1fr); overflow: visible; }
.bottom { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-top: 14px; border-top: 1px solid var(--mat-line); }
.add-exercise { min-height: 40px; padding-inline: 18px; font-size: var(--fs-sm); }
.bottom .button { min-height: 40px; padding-inline: 22px; border-radius: 999px; }
.face-enter-active { transition: opacity 200ms ease; }
.face-leave-active { transition: opacity 120ms ease; }
.face-enter-from, .face-leave-to { opacity: 0; }
@media (max-width: 760px) {
  .strength-panel { height: auto; }
  .columns { grid-template-rows: none; grid-template-columns: minmax(0, 1fr); }
  .side { overflow: visible; }
}
@media (prefers-reduced-motion: reduce) { .face-enter-active, .face-leave-active { transition: none; } }
</style>

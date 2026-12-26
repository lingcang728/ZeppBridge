<script setup lang="ts">
/**
 * 单天页里的一条训练（2026-10-12 第 3 批重做；用户：「人工修改体验极差」）：
 *   - 名字、训练目的、要点直接改；缺目的 / 缺要点时红框（发不了）。
 *   - 运动大类、子类型用能拖的胶囊；手表只认大类这件事写在旁边的「?」里。
 *   - 总览条（PlanStrip）：点柱子 = 选中那一步并滚过去、展开；展开着的那一步在条上亮着，鼠标经过别的行不改它。
 *   - 每一步是一张卡：色条、名字、多久、目标；点开就地展开滚轮精调（StepEditor）和「删掉这一步」，
 *     收起时高度平滑过渡。重复组单独一张组卡，「×N」胶囊左右拨或点 − / + 改轮数，组里改一步每一轮都跟着变。
 *   - 加一步、删一步：那张卡从零高度长开 / 收拢，总览条上的柱子同时长出来 / 收掉；换运动时子类型胶囊跟着换（SwapBox）。
 *   - 底部一排「加一步」：每一格画着加进来的那几根柱子（默认值见 lib/trainingPlan/edit.ts 的 addTemplate）。
 * 画面先变、草稿后写：每一下先改 `shown`，再经 useAiHub.queueEdit 攒着写回草稿、由后端重新校验；全部落定后
 * 换回校验过的那一份（没写成就自然退回原样）。已经发出去的计划第一下改动时先拿回来变成草稿。
 */
import { computed, nextTick, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import RollingNumber from '../RollingNumber.vue';
import SegmentTrack from '../SegmentTrack.vue';
import SwapBox from '../SwapBox.vue';
import InfoNote from '../InfoNote.vue';
import PlanStrip from './PlanStrip.vue';
import StepEditor from './StepEditor.vue';
import { useAiHub } from '../../composables/ai/useAiHub';
import { paced } from '../../lib/motion/timing';
import { workoutProfile, type ProfileSegment, type StepRow } from '../../lib/trainingPlan/profile';
import { INTENSITY_COLOR } from '../../lib/trainingPlan/intensity';
import { SPORT_VARIANTS, retypeWorkout } from '../../lib/trainingPlan/reshape';
import { addStep, removeStep, setRepeat, setStepLength, setStepTarget, setText, type AddKind } from '../../lib/trainingPlan/edit';
import { local } from '../../lib/trainingPlan/localEdit';
import type { PlanDocument, PlanIntensity, PlanIssue, PlanSport, PlanStepLength, PlanTarget, PlanVariant, PlanWorkout } from '../../types/trainingPlan';
import { usePlanText } from './usePlanText';
import { useEditorText } from './editor.i18n';
import { lessMotion } from '../../lib/motion/lessMotion';

const props = defineProps<{
  workout: PlanWorkout;
  /** 这条训练在（改动那一刻的）草稿原文里是第几条。 */
  locate: (document: PlanDocument) => number | null;
  issues: PlanIssue[];
  editable: boolean;
}>();
const hub = useAiHub();
const { sport, intensity, length, target, variant } = usePlanText();
const e = useEditorText();
const root = ref<HTMLElement | null>(null);
/** 展开着的那一步（路径键 `i` / `i.j`）：总览条和步骤卡共用。 */
const open = ref<string | null>(null);
/** 画面上的这一条：改动先落在这里，草稿写完、校验回来再换成那一份。 */
const shown = ref<PlanWorkout>(props.workout);
let writing = 0;
watch(() => props.workout, (now) => { if (!writing) shown.value = now; });
/**
 * 每一步自己的编号，跟着加、删一起挪：最前面加一步热身时，长出来的是热身那一张，不是最后一张。
 * 草稿换了一份、步数对不上时重排。
 */
type StepId = { id: number; inner: number[] };
let nextId = 0;
const idFor = (node?: PlanWorkout['steps'][number]): StepId => ({ id: nextId++, inner: node?.type === 'repeat' ? node.steps.map(() => nextId++) : [] });
const ids = ref<StepId[]>(shown.value.steps.map(idFor));
const fits = (node: PlanWorkout['steps'][number], at?: StepId) => !!at && at.inner.length === (node.type === 'repeat' ? node.steps.length : 0);
watch(shown, (now) => {
  if (ids.value.length !== now.steps.length || !now.steps.every((node, i) => fits(node, ids.value[i]))) ids.value = now.steps.map(idFor);
}, { flush: 'sync' });
const barKey = (path: number[]) => { const at = ids.value[path[0]!]; return String(path.length > 1 ? at?.inner[path[1]!] : at?.id); };
const profile = computed(() => workoutProfile(shown.value));
const missing = (code: string) => props.issues.some((issue) => issue.message_code === code);

type Change = (document: PlanDocument, index: number) => PlanDocument;
const write = async (change: Change) => {
  writing += 1;
  try {
    await hub.queueEdit((doc) => {
      const index = props.locate(doc);
      return index === null ? doc : change(doc, index);
    }, [props.workout.date]);
  } finally {
    writing -= 1;
    if (!writing) { await nextTick(); if (!writing) shown.value = props.workout; }
  }
};
/** 拨滚轮一路在变：同一步同一项还没写出去的，只留最后一个值。改了步骤的先后就不能再合并。 */
const waiting = new Map<string, { change: Change }>();
const apply = (next: PlanWorkout, change: Change, slot?: string) => {
  shown.value = next;
  const held = slot ? waiting.get(slot) : undefined;
  if (held) { held.change = change; return Promise.resolve(); }
  if (!slot) { waiting.clear(); return write(change); }
  const box = { change };
  waiting.set(slot, box);
  return write((doc, i) => {
    if (waiting.get(slot) === box) waiting.delete(slot);
    return box.change(doc, i);
  });
};

const sportItems = computed(() => (['running', 'cycling', 'pool_swim', 'open_water_swim'] as PlanSport[]).map((value) => ({ value, label: sport(value) })));
const variantItems = computed(() => SPORT_VARIANTS[shown.value.sport].map((value) => ({ value, label: variant(shown.value.sport, value) ?? value })));
const setSport = (value: PlanSport) => {
  const next = local.sport(shown.value, value);
  void apply(next, (doc, i) => retypeWorkout(doc, i, value, next.variant ?? undefined));
};
const setVariant = (value: PlanVariant) => {
  const kind = shown.value.sport;
  void apply({ ...shown.value, variant: value }, (doc, i) => retypeWorkout(doc, i, kind, value));
};
const setField = (field: 'name' | 'focus' | 'description', event: Event) => {
  const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  const current = field === 'name' ? shown.value.name : shown.value[field] ?? '';
  if (value.trim() !== current.trim()) void apply({ ...shown.value, [field]: value.trim() }, (doc, i) => setText(doc, i, field, value));
};

const keyOf = (path: number[]) => path.join('.');
const pathOf = (key: string) => key.split('.').map(Number);
const setLength = (key: string, value: PlanStepLength) => void apply(local.step(shown.value, pathOf(key), { length: value }), (doc, i) => setStepLength(doc, i, pathOf(key), value), `length ${key}`);
const setTarget = (key: string, value: PlanTarget) => void apply(local.step(shown.value, pathOf(key), { target: value }), (doc, i) => setStepTarget(doc, i, pathOf(key), value), `target ${key}`);
const toggle = (key: string) => { if (props.editable) open.value = open.value === key ? null : key; };
/** 点总览条上的柱子：选中那一步、滚过去、展开。 */
const select = async (key: string) => {
  if (!props.editable) return;
  open.value = key;
  await nextTick();
  const card = root.value?.querySelector(`[data-step="${key}"]`);
  // 等它长到位再滚：正在长的时候量到的高度不算数。
  await Promise.allSettled((card?.closest('.steps > li') ?? card)?.getAnimations({ subtree: true }).map((run) => run.finished) ?? []);
  card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
const remove = (key: string) => {
  open.value = null;
  const path = pathOf(key);
  const next = local.remove(shown.value, path);
  const inside = path.length > 1 && next.steps.length === shown.value.steps.length;
  ids.value = inside ? ids.value.map((at, i) => (i === path[0] ? { ...at, inner: at.inner.filter((_, j) => j !== path[1]) } : at)) : ids.value.filter((_, i) => i !== path[0]);
  void apply(next, (doc, i) => removeStep(doc, i, path));
};
const ADDS: AddKind[] = ['warmup', 'step', 'repeat', 'cooldown'];
const addLabel = (kind: AddKind) => ({ warmup: e.value.addWarmup, step: e.value.addStep, repeat: e.value.addRepeat, cooldown: e.value.addCooldown })[kind];
const add = async (kind: AddKind) => {
  const { workout, index } = local.add(shown.value, kind);
  ids.value = [...ids.value.slice(0, index), idFor(workout.steps[index]), ...ids.value.slice(index)];
  void apply(workout, (doc, i) => addStep(doc, i, kind).document);
  await select(kind === 'repeat' ? `${index}.0` : String(index));
};
/** 每一格画的是加进来的那几根柱子：高度按强度。 */
const SHAPE: Record<AddKind, PlanIntensity[]> = { warmup: ['warmup'], step: ['active'], repeat: ['active', 'recovery', 'active', 'recovery'], cooldown: ['cooldown'] };
const TALL: Partial<Record<PlanIntensity, string>> = { warmup: '55%', active: '82%', recovery: '42%', cooldown: '45%' };

/* 「×N」胶囊：左右拨（每 28px 一轮）或点两边的 − / +。 */
let swipe: { x: number; times: number; index: number } | null = null;
const repeatDraft = ref<{ index: number; times: number } | null>(null);
const timesOf = (index: number, times: number) => (repeatDraft.value?.index === index ? repeatDraft.value.times : times);
const startSwipe = (event: PointerEvent, index: number, times: number) => {
  if (!props.editable || (event.target as Element).closest('button')) return;
  (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
  swipe = { x: event.clientX, times, index };
};
const moveSwipe = (event: PointerEvent) => {
  if (!swipe) return;
  const times = Math.min(50, Math.max(1, swipe.times + Math.round((event.clientX - swipe.x) / 28)));
  repeatDraft.value = { index: swipe.index, times };
};
const endSwipe = () => {
  const draft = repeatDraft.value;
  const began = swipe;
  swipe = null;
  if (draft && began && draft.times !== began.times) void apply(local.repeat(shown.value, draft.index, draft.times), (doc, i) => setRepeat(doc, i, draft.index, draft.times));
  repeatDraft.value = null;
};
const bump = (index: number, times: number, by: number) => void apply(local.repeat(shown.value, index, times + by), (doc, i) => setRepeat(doc, i, index, times + by));

const whatOf = (row: StepRow) => `${intensity(row.intensity)} · ${length(row.length)}`;
const targetOf = (row: StepRow) => (row.target.type === 'open' ? '' : target(row.target));
/** 总览条提示里的读数：和步骤卡上同一句。 */
const rowAt = (path: number[]): StepRow | null => {
  const group = profile.value.groups[path[0]!];
  if (!group) return null;
  return group.kind === 'step' ? group.row : group.rows[path[1] ?? 0] ?? null;
};
const describe = (segment: ProfileSegment) => {
  const row = rowAt(segment.path);
  if (!row) return intensity(segment.intensity);
  const aim = targetOf(row);
  return aim ? `${whatOf(row)} · ${aim}` : whatOf(row);
};

/* 展开 / 收起：高度平滑过渡。开一张、关另一张用同一段时长和曲线，一长一缩正好抵消，下面的行不晃。 */
const FOLD = 340;
const EASE = 'cubic-bezier(.4, .6, .2, 1)';
const reduced = () => lessMotion();
const grow = (el: Element, done: () => void) => {
  if (reduced()) { done(); return; }
  const h = (el as HTMLElement).scrollHeight;
  el.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: paced(FOLD), easing: EASE }).finished.then(done, done);
};
/** 加进来 / 删掉的一张卡：连同它和上一张之间的空隙一起长开、收拢，下面的跟着让位。 */
const growCard = (el: Element, done: () => void) => {
  const card = el as HTMLElement;
  if (reduced()) { done(); return; }
  card.style.overflow = 'clip';
  const free = () => { card.style.overflow = ''; done(); };
  card.animate([{ height: '0px', marginTop: '-8px', opacity: 0, scale: '.96' }, { opacity: .5, offset: .4 }, { height: `${card.offsetHeight}px`, marginTop: '0px', opacity: 1, scale: '1' }], { duration: paced(420), easing: EASE }).finished.then(free, free);
};
const shrinkCard = (el: Element, done: () => void) => {
  const card = el as HTMLElement;
  if (reduced()) { done(); return; }
  Object.assign(card.style, { overflow: 'clip', pointerEvents: 'none' });
  card.animate([{ height: `${card.offsetHeight}px`, marginTop: '0px', opacity: 1, scale: '1' }, { opacity: 0, offset: .6 }, { height: '0px', marginTop: '-8px', opacity: 0, scale: '.96' }], { duration: paced(340), easing: EASE, fill: 'forwards' }).finished.then(done, done);
};
const shrink = (el: Element, done: () => void) => {
  if (reduced()) { done(); return; }
  const h = (el as HTMLElement).offsetHeight;
  el.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: paced(FOLD), easing: EASE }).finished.then(done, done);
};
</script>

<template>
  <article ref="root" class="workout-editor">
    <header class="fields">
      <label class="ai-field field name"><span class="ai-field-label">{{ e.nameLabel }}</span>
        <input class="ai-field-input" type="text" :value="shown.name" :disabled="!editable" maxlength="60" @change="setField('name', $event)" />
      </label>
      <label :class="['ai-field', 'field', { bad: missing('ui.training_plan.issue.missing_focus') }]"><span class="ai-field-label">{{ e.focusLabel }}</span>
        <input class="ai-field-input" type="text" :value="shown.focus ?? ''" :placeholder="e.focusPlaceholder" :disabled="!editable" maxlength="20" @change="setField('focus', $event)" />
        <small v-if="missing('ui.training_plan.issue.missing_focus')">{{ e.required }}</small>
      </label>
      <label :class="['ai-field', 'field', 'wide', { bad: missing('ui.training_plan.issue.missing_description') }]"><span class="ai-field-label">{{ e.descriptionLabel }}</span>
        <textarea class="ai-field-input" rows="2" :value="shown.description ?? ''" :placeholder="e.descriptionPlaceholder" :disabled="!editable" @change="setField('description', $event)"></textarea>
        <small v-if="missing('ui.training_plan.issue.missing_description')">{{ e.required }}</small>
      </label>
    </header>
    <div class="kinds">
      <SegmentTrack :items="sportItems" :model-value="shown.sport" :disabled="!editable" :aria-label="e.sportLabel" @update:model-value="setSport" />
      <SwapBox :swap="shown.sport">
        <template v-if="variantItems.length">
          <SegmentTrack :items="variantItems" :model-value="(shown.variant ?? '') as PlanVariant" :disabled="!editable" :aria-label="e.variantLabel" @update:model-value="setVariant" />
          <InfoNote :label="e.sportLabel" :what="e.sportWhat" :how="e.sportHow" />
        </template>
      </SwapBox>
    </div>

    <PlanStrip :profile="profile" :key-for="barKey" :describe="describe" :active="open" :interactive="editable" @select="select" />

    <TransitionGroup tag="ol" class="steps" :css="false" @enter="growCard" @leave="shrinkCard">
      <template v-for="(group, index) in profile.groups" :key="ids[index]?.id ?? index">
        <li v-if="group.kind === 'step'" :data-step="keyOf([index])" :class="['step-card', { open: open === keyOf([index]) }]" :style="{ '--c': INTENSITY_COLOR[group.row.intensity] }">
          <button type="button" class="step-head" :aria-expanded="open === keyOf([index])" :disabled="!editable" @click="toggle(keyOf([index]))">
            <i aria-hidden="true"></i><span class="what">{{ intensity(group.row.intensity) }}</span><RollingNumber class="long" :value="length(group.row.length)" /><RollingNumber :class="['aim', { blank: !targetOf(group.row) }]" :value="targetOf(group.row)" />
            <Icon class="chev" name="chevron-right" :size="15" />
          </button>
          <Transition :css="false" @enter="grow" @leave="shrink">
            <div v-if="open === keyOf([index])" class="step-body">
              <StepEditor :length="group.row.length" :target="group.row.target" @length="setLength(keyOf([index]), $event)" @target="setTarget(keyOf([index]), $event)">
                <button type="button" class="drop" @click="remove(keyOf([index]))"><Icon name="trash" :size="14" />{{ e.deleteStep }}</button>
              </StepEditor>
            </div>
          </Transition>
        </li>
        <li v-else class="group-card">
          <div class="group-head">
            <span class="rep-capsule" :title="e.roundsHint" @pointerdown="startSwipe($event, index, group.times)" @pointermove="moveSwipe" @pointerup="endSwipe" @pointercancel="endSwipe">
              <button type="button" :disabled="!editable || group.times <= 1" :aria-label="`${e.roundsHint}: ${group.times - 1}`" @click="bump(index, group.times, -1)">−</button>
              <b><RollingNumber :value="`×${timesOf(index, group.times)}`" /></b>
              <button type="button" :disabled="!editable || group.times >= 50" :aria-label="`${e.roundsHint}: ${group.times + 1}`" @click="bump(index, group.times, 1)">+</button>
            </span>
          </div>
          <TransitionGroup tag="ol" :css="false" @enter="growCard" @leave="shrinkCard">
            <li v-for="(inner, innerIndex) in group.rows" :key="ids[index]?.inner[innerIndex] ?? innerIndex" :data-step="keyOf([index, innerIndex])"
              :class="['step-card', { open: open === keyOf([index, innerIndex]) }]" :style="{ '--c': INTENSITY_COLOR[inner.intensity] }">
              <button type="button" class="step-head" :aria-expanded="open === keyOf([index, innerIndex])" :disabled="!editable" @click="toggle(keyOf([index, innerIndex]))">
                <i aria-hidden="true"></i><span class="what">{{ intensity(inner.intensity) }}</span><RollingNumber class="long" :value="length(inner.length)" /><RollingNumber :class="['aim', { blank: !targetOf(inner) }]" :value="targetOf(inner)" />
                <Icon class="chev" name="chevron-right" :size="15" />
              </button>
              <Transition :css="false" @enter="grow" @leave="shrink">
                <div v-if="open === keyOf([index, innerIndex])" class="step-body">
                  <StepEditor :length="inner.length" :target="inner.target" @length="setLength(keyOf([index, innerIndex]), $event)" @target="setTarget(keyOf([index, innerIndex]), $event)">
                    <button type="button" class="drop" @click="remove(keyOf([index, innerIndex]))"><Icon name="trash" :size="14" />{{ e.deleteStep }}</button>
                  </StepEditor>
                </div>
              </Transition>
            </li>
          </TransitionGroup>
        </li>
      </template>
    </TransitionGroup>
    <div v-if="editable" class="adds">
      <button v-for="kind in ADDS" :key="kind" type="button" class="add" @click="add(kind)">
        <span class="shape" aria-hidden="true"><i v-for="(part, index) in SHAPE[kind]" :key="index" :style="{ height: TALL[part], background: INTENSITY_COLOR[part] }" /></span>
        <span>{{ addLabel(kind) }}</span><Icon class="plus" name="plus" :size="16" />
      </button>
    </div>
  </article>
</template>

<style scoped src="./PlanWorkoutEditor.css"></style>
<style scoped>
.rep-capsule button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>

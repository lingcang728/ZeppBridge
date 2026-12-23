/* 录入面板的状态：每天一份草稿，关掉弹层、重开应用都还在，存完才清。
 * 整个面板只有一份，子组件各自取用，不逐层传。 */
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { tauriApi, toUserMessage } from '../../../composables/useTauriApi';
import { dayKey } from '../../../lib/aiTask/bridgeScale';
import { bodyMassUnitLabel } from '../../../lib/units';
import {
  emptyDraft, exercisesFromRows, exercisesFromTemplate, planFromRows, sameExercise, setCount, type DraftExercise, type StrengthDraft, type WeightUnit,
} from '../../../lib/strength/logDraft';
import type { StrengthExercise, StrengthLog, StrengthLogDay, StrengthPicker, StrengthTemplate } from '../../../types/strengthLog';

const STORE = 'zeppbridge.strength-draft.v1';
/** 忘了收尾的草稿留几天。 */
const KEEP_DAYS = 7;

const readStore = (): Record<string, StrengthDraft> => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, StrengthDraft>;
    const oldest = dayKey(new Date(Date.now() - KEEP_DAYS * 86_400_000));
    return Object.fromEntries(Object.entries(saved).filter(([day, draft]) => day >= oldest && Array.isArray(draft?.exercises)));
  } catch { return {}; }
};

const drafts = reactive<Record<string, StrengthDraft>>(readStore());
const day = ref('');
/** 每改一步之前整份草稿留一张底，撤销就是换回上一张。 */
const past = ref<string[]>([]);
/** 翻到某一天：那天没有草稿就放一份空的。 */
const openDay = (next: string) => { drafts[next] ??= emptyDraft(); if (next !== day.value) past.value = []; day.value = next; };
openDay(dayKey());
const draft = computed<StrengthDraft>(() => drafts[day.value]!);
const keep = () => { past.value = [...past.value.slice(-49), JSON.stringify(draft.value)]; };
const undo = () => {
  const last = past.value[past.value.length - 1];
  if (!last) return;
  past.value = past.value.slice(0, -1);
  drafts[day.value] = JSON.parse(last) as StrengthDraft;
};
const canUndo = computed(() => past.value.length > 0);
let nextUid = Math.max(0, ...Object.values(drafts).flatMap((one) => one.exercises.map((item) => item.uid))) + 1;
const uid = () => nextUid++;

let saving = 0;
watch(drafts, () => {
  window.clearTimeout(saving);
  saving = window.setTimeout(() => {
    try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.entries(drafts).filter(([, one]) => one.exercises.length)))); } catch { /* 存不下就只留在内存里 */ }
  }, 250);
}, { deep: true });

const picker = shallowRef<StrengthPicker | null>(null);
const pickerError = ref('');
const today = shallowRef<StrengthLogDay>({ logs: [], workouts: [] });
const templates = shallowRef<StrengthTemplate[]>([]);

const unit = (): WeightUnit => (bodyMassUnitLabel() === 'lb' ? 'lb' : 'kg');
const all = () => picker.value?.exercises ?? [];

const loadPicker = async () => {
  try { picker.value = await tauriApi.strengthPicker(); pickerError.value = ''; } catch (cause) { pickerError.value = toUserMessage(cause); }
};
const loadDay = async () => {
  const asked = day.value;
  try { const found = await tauriApi.strengthLogDay(asked); if (asked === day.value) today.value = found; } catch { if (asked === day.value) today.value = { logs: [], workouts: [] }; }
};
const loadTemplates = async () => { try { templates.value = await tauriApi.strengthTemplates(); } catch { templates.value = []; } };

/** 今天、新的一次、第一个动作：从这时开始计时。 */
const startClock = () => {
  const one = draft.value;
  if (one.logId === null && !one.startedAt && day.value === dayKey()) one.startedAt = new Date().toISOString();
};

const lastSets = (exercise: StrengthExercise) => picker.value?.recent.find((one) => sameExercise(one.exercise, exercise))?.sets ?? [];

/** 放进一个动作并翻到它；已经在里面就直接翻过去。 */
const addExercise = (exercise: StrengthExercise): DraftExercise => {
  const one = draft.value;
  let item = one.exercises.find((other) => sameExercise(other.exercise, exercise));
  if (!item) {
    keep();
    startClock();
    one.exercises.push({ uid: uid(), exercise, unit: unit(), sets: [], plan: planFromRows(lastSets(exercise), exercise, unit()), planned: false });
    item = one.exercises[one.exercises.length - 1]!;
  }
  one.activeUid = item.uid;
  return item;
};

const removeExercise = (item: DraftExercise) => {
  const one = draft.value;
  const at = one.exercises.findIndex((other) => other.uid === item.uid);
  if (at < 0) return;
  keep();
  one.exercises.splice(at, 1);
  if (one.activeUid === item.uid) one.activeUid = (one.exercises[at] ?? one.exercises[at - 1])?.uid ?? null;
  // 一个动作都不剩：等于没开始，计时和模板也放掉。
  if (!one.exercises.length && one.logId === null) drafts[day.value] = emptyDraft();
};

const useTemplate = (template: StrengthTemplate) => {
  keep();
  const exercises = exercisesFromTemplate(template.exercises, all(), unit(), uid);
  drafts[day.value] = { ...emptyDraft(), template: { id: template.id, name: template.name }, exercises, activeUid: exercises[0]?.uid ?? null };
  startClock();
};

const editLog = (log: StrengthLog) => {
  past.value = [];
  const exercises = exercisesFromRows(log.sets, all(), uid);
  drafts[day.value] = { ...emptyDraft(), logId: log.id, startTime: log.start_time, endTime: log.end_time, exercises, activeUid: exercises[0]?.uid ?? null };
};

const reset = () => { past.value = []; drafts[day.value] = emptyDraft(); };

const active = computed(() => draft.value.exercises.find((one) => one.uid === draft.value.activeUid) ?? null);
const totalSets = computed(() => setCount(draft.value.exercises));

export const useStrengthDraft = () => ({
  day, openDay, draft, active, totalSets, picker, pickerError, today, templates,
  loadPicker, loadDay, loadTemplates, addExercise, removeExercise, useTemplate, editLog, reset, keep, undo, canUndo,
});

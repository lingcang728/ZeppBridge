/**
 * 任务草稿控制器（全局单例，和 useSyncController 一个形态）。
 *
 * 只管「这份草稿是什么、怎么改、怎么存」。后端资料（任务列表、模板、
 * 运动）归 `useAiTaskLibrary`；预览覆盖归 `useAiTaskPreview`；交付归
 * `useAiTaskHandoff`。
 *
 * 撤销栈管「选择」：类别进出、运动勾选、模板套用。每次存的是
 * 动作前那一刻的选择快照，撤销就是整块还原——不用为每种动作写反向操作。
 * 天数、文字这类连续编辑不进栈。
 */
import { computed, ref } from 'vue';
import { backend, toUserMessage } from '../lib/bridge';
import type {
  AiTask,
  AiTaskAttachmentRef,
  AiTaskCategory,
  AiTaskCategoryRange,
  AiTaskDetailLevel,
  AiTaskTemplate,
} from '../lib/bridge/types';
import {
  applyTemplateToDraft,
  dropLegacyMetricExclusions,
  isTaskDirty,
  newTaskDraft,
  taskSnapshot,
} from '../lib/aiTask/draft';
import { AI_TASK_CATEGORY_META, categoryRangeOf, FOOD_EXCLUSION, foodIncluded, withCategoryRange } from '../lib/aiTask/categories';
import { createUndoStack } from '../lib/aiTask/undoStack';
import { useAiTaskLibrary } from './useAiTaskLibrary';
import { defineMessages, messagesOf } from '../i18n';

const messages = defineMessages(
  { loadFailed: '任务读取失败', saveFailed: '任务保存失败', deleteFailed: '任务删除失败', untitled: '未命名任务' },
  { loadFailed: 'Could not load task', saveFailed: 'Could not save task', deleteFailed: 'Could not delete task', untitled: 'Untitled task' },
  { loadFailed: 'No se pudo cargar la tarea', saveFailed: 'No se pudo guardar la tarea', deleteFailed: 'No se pudo eliminar la tarea', untitled: 'Tarea sin título' },
  'composables/useAiTaskDraft',
);
const copy = () => messagesOf(messages);

type Selection = Pick<AiTask, 'categories' | 'workout_ids' | 'template_id' | 'detail_level'>;

/** 最近一次进撤销栈的改动：撤销胶囊用它说「已移出『睡眠』」。 */
export interface DraftChange {
  seq: number;
  kind: 'category' | 'workout' | 'template';
  category?: AiTaskCategory;
  workoutId?: string;
  /** 改完以后它是不是在交付范围里（加入 / 保留 / 选中为 true）。 */
  included: boolean;
}

const library = useAiTaskLibrary();
const draft = ref<AiTask>(newTaskDraft());
/** 上次保存/加载时的快照；脏标记 = 现在 ≠ 基线。 */
const baseline = ref(taskSnapshot(draft.value));
const undoStack = createUndoStack<Selection>();
/* undoStack 是普通数组不是响应式；undoDepth 是它的响应式影子。 */
const undoDepth = ref(0);
const lastChange = ref<DraftChange | null>(null);
let changeSeq = 0;
const noteChange = (change: Omit<DraftChange, 'seq'>) => {
  changeSeq += 1;
  lastChange.value = { ...change, seq: changeSeq };
};
const busy = ref<false | 'load' | 'save' | 'delete'>(false);
const lastError = ref<string | null>(null);
const savedNotice = ref(false);
/** 载入的旧任务带指标级排除（已弃）：丢掉它们时置真，界面说一句。 */
const legacyNotice = ref(false);
let savedNoticeTimer: ReturnType<typeof setTimeout> | undefined;

const dirty = computed(() => isTaskDirty(draft.value, baseline.value));
const canUndo = computed(() => undoDepth.value > 0);

const cloneRanges = (ranges: AiTaskCategoryRange[]) =>
  ranges.map((range) => ({ ...range, excluded_metrics: [...(range.excluded_metrics ?? [])] }));

const rememberSelection = () => {
  const { categories, workout_ids, template_id, detail_level } = draft.value;
  undoStack.push({ categories: cloneRanges(categories), workout_ids: [...workout_ids], template_id, detail_level });
  undoDepth.value = undoStack.size;
};

const clearUndo = () => {
  undoStack.clear();
  undoDepth.value = 0;
  lastChange.value = null;
};

const markBaseline = () => {
  baseline.value = taskSnapshot(draft.value);
};

const patchDraft = (patch: Partial<AiTask>) => {
  draft.value = { ...draft.value, ...patch };
};

const patchRange = (category: AiTaskCategory, patch: Partial<AiTaskCategoryRange>) => {
  const next = { ...categoryRangeOf(draft.value.categories, category), ...patch };
  patchDraft({ categories: withCategoryRange(draft.value.categories, next) });
};

/** 点模板之前的样子（类别、天数、运动、详细程度）：问题被删空时整个回到这里。 */
let beforeTemplate: Selection | null = null;

const replaceDraft = (task: AiTask) => {
  beforeTemplate = null;
  draft.value = task;
  clearUndo();
  markBaseline();
  savedNotice.value = false;
};

/*
 * 异步回执的归属（代码审查 R03）：
 * - `draftGen`：草稿换了「是哪一份」就加一——载入、新建、删掉当前那份。
 *   回执回来时代次变了，说明用户已经去看别的任务，回执不许再碰草稿。
 * - `busyOwner`：busy 由最后开始的那个操作持有，旧操作的 finally 不替新操作清忙。
 * - `saveChain`：保存排队。第二次保存要等第一次拿到 id，否则两次都会新建。
 */
let draftGen = 0;
let busyOwner = 0;
let opSeq = 0;
let saveChain: Promise<unknown> = Promise.resolve();
let savesInFlight = 0;

const beginBusy = (kind: 'load' | 'save' | 'delete') => {
  opSeq += 1;
  busyOwner = opSeq;
  busy.value = kind;
  return opSeq;
};
const endBusy = (op: number) => {
  if (busyOwner === op) busy.value = false;
};

const loadTask = async (id: string) => {
  const op = beginBusy('load');
  draftGen += 1;
  const gen = draftGen;
  lastError.value = null;
  try {
    const task = await backend.aiTaskGet(id);
    if (gen !== draftGen) return; // 等待期间切到了别的任务或新建：丢掉旧回执
    const cleaned = dropLegacyMetricExclusions(task);
    legacyNotice.value = cleaned.droppedCount > 0;
    replaceDraft(cleaned.task);
    await library.ensureWorkouts(task.workout_ids);
  } catch (error) {
    if (gen === draftGen) lastError.value = toUserMessage(error, copy().loadFailed);
    throw error;
  } finally {
    endBusy(op);
  }
};

/**
 * 最近 90 天一天记录都没有的类别（useBridgeStrip 每次读完条带告诉这里，1D·D8）：没存过、也没动过的新草稿默认不勾它们。
 * 每份草稿只套一次——用户自己勾回来以后，同步出新条带也不会再被取消。悄悄改、不进撤销栈、不算「有改动未保存」。
 */
let emptyCategories = new Set<AiTaskCategory>();
let emptyAppliedGen = -1;
const applyEmptyDefaults = () => {
  if (draft.value.id || dirty.value || emptyAppliedGen === draftGen || !emptyCategories.size) return;
  emptyAppliedGen = draftGen;
  if (!draft.value.categories.some((range) => range.enabled && emptyCategories.has(range.category))) return;
  draft.value = { ...draft.value, categories: draft.value.categories.map((range) => (emptyCategories.has(range.category) ? { ...range, enabled: false } : range)) };
  markBaseline();
};
const setEmptyCategories = (next: Set<AiTaskCategory>) => {
  emptyCategories = next;
  applyEmptyDefaults();
};

const resetDraft = () => {
  draftGen += 1;
  replaceDraft(newTaskDraft());
  applyEmptyDefaults();
  lastError.value = null;
  legacyNotice.value = false;
  const gen = draftGen;
  void backend.getUserPrefs().then(prefs => {
    if (gen === draftGen && !draft.value.personal_note) setPersonalNote(prefs.ai_profile_note ?? '');
  }).catch(() => undefined);
};

const showSavedNotice = () => {
  savedNotice.value = true;
  clearTimeout(savedNoticeTimer);
  savedNoticeTimer = setTimeout(() => {
    savedNotice.value = false;
  }, 4000);
};

/**
 * `fallbackTitle`：标题为空时存成什么（页面按模板和运动自动生成）。
 *
 * 没存过的草稿永远新建（代码审查 R02）：标题不是身份，同名的两个任务可以
 * 并存。存过一次后 `draft.id` 就有了，同一份草稿再存是原位更新。
 */
const saveDraft = (fallbackTitle?: string): Promise<AiTask> => {
  // 没有在途的保存就当场开始（拍下点击那一刻的草稿）；有就排在它后面。
  const run = savesInFlight === 0
    ? saveNow(fallbackTitle)
    : saveChain.then(() => saveNow(fallbackTitle));
  savesInFlight += 1;
  const settled = run.catch(() => undefined).finally(() => {
    savesInFlight -= 1;
  });
  saveChain = settled;
  return run;
};

const saveNow = async (fallbackTitle?: string): Promise<AiTask> => {
  const op = beginBusy('save');
  const gen = draftGen;
  const sentSnapshot = taskSnapshot(draft.value);
  lastError.value = null;
  try {
    const task = { ...draft.value };
    if (!task.title.trim()) task.title = fallbackTitle?.trim() || copy().untitled;
    const saved = await backend.aiTaskSave(task);
    if (gen === draftGen) {
      if (taskSnapshot(draft.value) === sentSnapshot) {
        draft.value = saved;
      } else {
        // 保存途中用户又改了：留住新改的内容，只认领后端分配的身份和时间；
        // 基线是已存的那版，所以仍是「有改动未保存」。
        draft.value = { ...draft.value, id: saved.id, created_at: saved.created_at, updated_at: saved.updated_at };
      }
      baseline.value = taskSnapshot(saved);
      showSavedNotice();
    }
    void library.loadTaskList();
    return saved;
  } catch (error) {
    if (gen === draftGen) lastError.value = toUserMessage(error, copy().saveFailed);
    throw error;
  } finally {
    endBusy(op);
  }
};

const deleteTask = async (id: string) => {
  const op = beginBusy('delete');
  lastError.value = null;
  try {
    await backend.aiTaskDelete(id);
    if (draft.value.id === id) resetDraft();
    await library.loadTaskList();
  } catch (error) {
    lastError.value = toUserMessage(error, copy().deleteFailed);
    throw error;
  } finally {
    endBusy(op);
  }
};

/** 选模板 = 选分析方向（带推荐数据范围）；null = 不用模板。问题不受影响。 */
const setTemplate = (template: AiTaskTemplate | null) => {
  if ((template?.id ?? null) === draft.value.template_id) return;
  rememberSelection();
  // 从「没有模板」点进一个模板时记住原样；在模板之间换来换去，原样还是第一次点之前的那一份。
  if (template && draft.value.template_id === null) {
    const { categories, workout_ids, template_id, detail_level } = draft.value;
    beforeTemplate = { categories: cloneRanges(categories), workout_ids: [...workout_ids], template_id, detail_level };
  }
  if (!template) beforeTemplate = null;
  draft.value = template ? applyTemplateToDraft(draft.value, template) : { ...draft.value, template_id: null };
  noteChange({ kind: 'template', included: template !== null });
};

const setCategoryEnabled = (category: AiTaskCategory, enabled: boolean) => {
  if (categoryRangeOf(draft.value.categories, category).enabled === enabled) return;
  rememberSelection();
  patchRange(category, { enabled });
  noteChange({ kind: 'category', category, included: enabled });
};

/** 一次改所有数据类别的回溯天数（任务头的「最近 N 天」胶囊）。改了就回到连续的一段：收集箱挑的日子作废。 */
const setWindowDays = (days: number) => {
  const next = Math.max(0, Math.floor(days));
  const windows = draft.value.categories.filter((range) => AI_TASK_CATEGORY_META[range.category].hasWindow);
  if (windows.every((range) => range.days_before === next && !range.picked_days?.length)) return;
  rememberSelection();
  patchDraft({
    categories: draft.value.categories.map((range) => (
      AI_TASK_CATEGORY_META[range.category].hasWindow ? { ...range, days_before: next, picked_days: [] } : range
    )),
  });
};

/**
 * 「应用到所有类别」（3.0.4）：把这一类的范围（回溯天数和挑过的日子）原样抄给其它有时间范围的类别，
 * 不用逐类打开「挑具体日子」逐月拖。开不开哪一类不动。
 */
const applyRangeToAll = (category: AiTaskCategory) => {
  const source = categoryRangeOf(draft.value.categories, category);
  const picked = [...(source.picked_days ?? [])];
  const same = (range: AiTaskCategoryRange) => range.days_before === source.days_before
    && (range.picked_days ?? []).join() === picked.join();
  const windows = draft.value.categories.filter((range) => AI_TASK_CATEGORY_META[range.category].hasWindow);
  if (windows.every(same)) return;
  rememberSelection();
  patchDraft({
    categories: draft.value.categories.map((range) => (
      AI_TASK_CATEGORY_META[range.category].hasWindow ? { ...range, days_before: source.days_before, picked_days: [...picked] } : range
    )),
  });
};

/**
 * 收集箱交过来的「这一类 × 这几天」（精修批次 7.3）：只开挑了的类别，每类只交挑的那几天。
 * `days_before` 设成从最早那天到今天，MCP 授权和「最近 N 天」的说法仍然说得通。
 */
const applyPicks = (byCategory: Map<AiTaskCategory, string[]>, today: string, workoutIds: string[] = []) => {
  rememberSelection();
  patchDraft({
    // 运动牌（一次运动一张，第三轮 B3）：这几次运动单独交给 AI。
    ...(workoutIds.length ? { workout_ids: [...new Set(workoutIds)] } : {}),
    categories: draft.value.categories.map((range) => {
      if (!AI_TASK_CATEGORY_META[range.category].hasWindow) return range;
      const days = [...new Set(byCategory.get(range.category) ?? [])].sort();
      if (!days.length) return { ...range, enabled: false, picked_days: [] };
      const span = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${days[0]}T00:00:00Z`)) / 86_400_000));
      return { ...range, enabled: true, days_before: span, picked_days: days };
    }),
  });
};

/**
 * 收集箱倒进舞台左边的牌（2026-10-08 横向舞台）：和 `applyPicks` 不同，只动箱子里有的那几类——
 * 那一类开起来、改成「只交挑的这几天」（和这一类已经挑过的日子合在一起）；别的类别原样不动。运动牌并进 workout_ids。
 */
const mergePicks = (byCategory: Map<AiTaskCategory, string[]>, today: string, workoutIds: string[] = []) => {
  if (!byCategory.size && !workoutIds.length) return;
  rememberSelection();
  patchDraft({
    ...(workoutIds.length ? { workout_ids: [...new Set([...draft.value.workout_ids, ...workoutIds])] } : {}),
    categories: draft.value.categories.map((range) => {
      const fresh = byCategory.get(range.category);
      if (!fresh?.length || !AI_TASK_CATEGORY_META[range.category].hasWindow) return range;
      const days = [...new Set([...(range.picked_days ?? []), ...fresh])].sort();
      const span = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${days[0]}T00:00:00Z`)) / 86_400_000));
      return { ...range, enabled: true, days_before: span, picked_days: days };
    }),
  });
  // 运动牌只并进 workout_ids：运动那一类本身也得开着，牌才会出现在左边。
  if (workoutIds.length) patchRange('workout', { enabled: true });
};

/**
 * 一键回到初始（10-13）：这一份任务里的数据回到「全部都交」——每一类都开着、回到默认的天数、挑过的具体日子清掉、
 * 单挑的运动清掉、详细程度和模板回到默认；问题、任务名、个人背景、附件不动。最近 90 天一条记录都没有的类别照旧不勾
 * （交上去也是空的）。这一下进撤销栈，点「撤销」能回来。
 */
const restoreAllData = () => {
  const fresh = newTaskDraft();
  const byCategory = new Map(fresh.categories.map((range) => [range.category, range]));
  rememberSelection();
  beforeTemplate = null;
  patchDraft({
    template_id: fresh.template_id,
    detail_level: fresh.detail_level,
    workout_ids: [],
    categories: draft.value.categories.map((range) => {
      const base = byCategory.get(range.category);
      if (!AI_TASK_CATEGORY_META[range.category].hasWindow || !base) return range;
      return { ...range, enabled: !emptyCategories.has(range.category), days_before: base.days_before, picked_days: [], excluded_metrics: [] };
    }),
  });
};
/** 现在是不是已经是初始的「全部都交」（按钮据此显隐）。 */
const atInitial = computed(() => {
  const fresh = newTaskDraft();
  const byCategory = new Map(fresh.categories.map((range) => [range.category, range]));
  return !draft.value.workout_ids.length && draft.value.template_id === fresh.template_id && draft.value.categories.every((range) => {
    const base = byCategory.get(range.category);
    if (!AI_TASK_CATEGORY_META[range.category].hasWindow || !base) return true;
    return range.enabled === !emptyCategories.has(range.category) && range.days_before === base.days_before && !range.picked_days?.length && foodIncluded(range);
  });
});

const setWorkoutSelected = (workoutId: string, selected: boolean) => {
  const ids = draft.value.workout_ids;
  if (ids.includes(workoutId) === selected) return;
  rememberSelection();
  patchDraft({ workout_ids: selected ? [...ids, workoutId] : ids.filter((id) => id !== workoutId) });
  noteChange({ kind: 'workout', workoutId, included: selected });
};

/**
 * 改问题。问题被删空、而当前用着模板：整个回到点模板之前——模板胶囊不再亮、任务名回到自动的「最近 N 天」、
 * 「你的过去」勾的类别和天数恢复原样（以前删掉问题后上面的选择不跟着变）。这一下也进撤销栈。
 */
const setPrompt = (prompt: string) => {
  patchDraft({ prompt });
  if (prompt.trim() || draft.value.template_id === null || !beforeTemplate) return;
  const restore = beforeTemplate;
  beforeTemplate = null;
  rememberSelection();
  patchDraft({ ...restore, categories: cloneRanges(restore.categories), workout_ids: [...restore.workout_ids], template_id: null });
  noteChange({ kind: 'template', included: false });
};

const undo = () => {
  const previous = undoStack.pop();
  undoDepth.value = undoStack.size;
  lastChange.value = null;
  if (previous) patchDraft(previous);
};

const setPersonalNote = (text: string) => {
  // 写了内容就把这个类别算进交付范围；清空不动开关——留/走是显式动作。
  patchDraft({ personal_note: text });
  if (text.trim()) patchRange('personal_note', { enabled: true });
};

const addAttachments = (refs: AiTaskAttachmentRef[]) => {
  if (!refs.length) return;
  patchDraft({ attachments: [...draft.value.attachments, ...refs] });
  patchRange('attachment', { enabled: true });
};

const removeAttachment = (id: string) => {
  const attachments = draft.value.attachments.filter((ref) => ref.id !== id);
  patchDraft({ attachments });
  if (!attachments.length) patchRange('attachment', { enabled: false });
};

/** 重新选择原件：保住 id，预览/准备返回的状态还能对上这条引用。 */
const replaceAttachment = (id: string, next: AiTaskAttachmentRef) => {
  patchDraft({ attachments: draft.value.attachments.map((ref) => (ref.id === id ? { ...next, id } : ref)) });
};

export function useAiTaskDraft() {
  return {
    draft,
    dirty,
    canUndo,
    lastChange,
    busy,
    lastError,
    savedNotice,
    loadTask,
    resetDraft,
    restoreAllData,
    atInitial,
    setEmptyCategories,
    saveDraft,
    deleteTask,
    setTemplate,
    setCategoryEnabled,
    /** 舞台上某一张牌背面改回溯天数：只改这一类，回到连续的一段（挑过的日子作废），进撤销栈。 */
    setCategoryDays: (category: AiTaskCategory, days: number) => {
      const next = Math.max(0, Math.floor(days));
      const range = categoryRangeOf(draft.value.categories, category);
      if (range.days_before === next && !range.picked_days?.length) return;
      rememberSelection();
      patchRange(category, { days_before: next, picked_days: [] });
    },
    /** 「身体」牌背面：这次带不带饮食，进撤销栈。 */
    setFoodIncluded: (include: boolean) => {
      if (foodIncluded(categoryRangeOf(draft.value.categories, 'body')) === include) return;
      rememberSelection();
      patchRange('body', { excluded_metrics: include ? [] : [FOOD_EXCLUSION] });
    },
    setWindowDays,
    applyRangeToAll,
    applyPicks,
    mergePicks,
    setIncludeWorkoutDay: (category: AiTaskCategory, include: boolean) =>
      patchRange(category, { include_workout_day: include }),
    legacyNotice,
    dismissLegacyNotice: () => { legacyNotice.value = false; },
    setWorkoutSelected,
    toggleWorkout: (workoutId: string) => setWorkoutSelected(workoutId, !draft.value.workout_ids.includes(workoutId)),
    undo,
    setPrompt,
    setPersonalNote,
    setTitle: (title: string) => patchDraft({ title }),
    setDetailLevel: (detail_level: AiTaskDetailLevel) => patchDraft({ detail_level }),
    setPreciseGps: (include_precise_gps: boolean) => patchDraft({ include_precise_gps }),
    setMcpShared: (mcp_shared: boolean) => patchDraft({ mcp_shared }),
    addAttachments,
    removeAttachment,
    replaceAttachment,
  };
}

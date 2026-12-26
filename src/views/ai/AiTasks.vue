<script setup lang="ts">
/**
 * 已保存的任务（/ai/tasks，从任务名胶囊右边那一格长出来）。以前是一个下拉列表。
 *
 * - 每个任务一张卡：点卡接着用这个任务、回到总页；卡上改名（就地输入框）、置顶、删除。
 * - 删除后底部出一枚「撤销」胶囊（6 秒），撤销就是把删掉的那份原样放回去（时间和置顶都不变）。
 * - 批量删除（第四轮 1D·D7）：长按一张卡进入挑选——没选的卡沉下去、选上的浮起发亮，按住拖过连着选，Esc / 「完成」退出；
 *   底部玻璃条「删除 N 个」「全选更早的」。一次写锁、一个事务删完（ai_task_delete_many），撤销把删掉的几份原样放回（ai_task_restore）。
 * - 置顶的排在最前；没置顶、30 天没动过的收进「更早」折叠组，不删除。
 * - 只有交给过 AI 的任务才会被保存（交给 AI 那一下才存），同模板、同范围、同一句问题会更新原来那一条
 *   （后端 save_ai_task 去重）。
 * - Prompt 库（批次 7）：按数据类别筛；每张卡能翻出以前的问法（改掉的提示词都留着）；
 *   导出 / 导入 `.zbprompt`——只带问法和类别，不带运动、日子、备注、附件。导入的也落在这一页。
 */
import { computed, onBeforeUnmount, ref, watch, type VNode } from 'vue';
import { useRouter } from 'vue-router';
import FoldTransition from '../../components/FoldTransition.vue';
import { holdRowInPlace } from '../../lib/motion/holdInPlace';
import { keyDone } from '../../lib/ime';
import PageHeader from '../../components/PageHeader.vue';
import Icon from '../../components/Icon.vue';
import TaskAct from '../../components/ai/TaskAct.vue';
import ObjectArt from '../../components/art/ObjectArt.vue';
import SegmentTrack from '../../components/SegmentTrack.vue';
import ExplainTitle from '../settings/sections/LabRowText.vue';
import { useAiHub } from '../../composables/ai/useAiHub';
import { useAiTaskDraft } from '../../composables/useAiTaskDraft';
import { useAiTaskLibrary } from '../../composables/useAiTaskLibrary';
import { useTaskSelection } from '../../composables/ai/useTaskSelection';
import { useHubText } from '../../components/ai/hub/hub.i18n';
import { backend, toUserMessage } from '../../lib/bridge';
import type { AiPromptVersion, AiTask, AiTaskSummary } from '../../lib/bridge/types';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { AI_TASK_CATEGORY_META, AI_TASK_CATEGORY_ORDER } from '../../lib/aiTask/categories';
import { aiTaskTextFor } from '../../lib/aiTask/copy';
import { revealInFolder } from '../../composables/useAiHandoff';
import PromptHistory from '../../components/ai/hub/PromptHistory.vue';
import { usePromptLibraryText } from '../../components/ai/hub/promptLibrary.i18n';
import '../../styles/ai-task.css';

defineOptions({ name: 'AiTasks' });
useAiHub();
const router = useRouter();
const { draft, loadTask, resetDraft, deleteTask, setTitle, setPrompt } = useAiTaskDraft();
const { taskList, libraryError, loadTaskList } = useAiTaskLibrary();
const h = useHubText();
const STALE_MS = 30 * 86_400_000;
const when = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return displayDateTimeFormatter({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
};
const stale = (task: AiTaskSummary) => !task.pinned && Date.now() - new Date(task.updated_at).getTime() > STALE_MS;
/* 按数据类别筛：只列出至少一个任务用到的数据类别，只有一种时不出这一排。 */
const lib = usePromptLibraryText();
const category = ref<string | null>(null);
const present = computed(() => AI_TASK_CATEGORY_ORDER.filter((c) => AI_TASK_CATEGORY_META[c].hasWindow
  && taskList.value.some((task) => task.categories?.includes(c))));
const shown = computed(() => (category.value ? taskList.value.filter((task) => task.categories?.includes(category.value!)) : taskList.value));
/* 删掉某一类的最后一个任务后，这一类不在筛选行里了（剩一种类别时整行都不出），筛选却还停在它上面：
   页面只剩「没有这一类的任务」，又没有按钮可以退回「全部」。 */
watch([present, () => taskList.value.length], () => {
  const c = category.value;
  if (c && (!present.value.includes(c as (typeof present.value)[number]) || present.value.length <= 1 || taskList.value.length <= 1)) category.value = null;
});
const ALL = 'all';
const filters = computed(() => [{ value: ALL, label: lib.value.all },
  ...present.value.map((c) => ({ value: c as string, label: aiTaskTextFor(AI_TASK_CATEGORY_META[c].labelCode) ?? c }))]);
/* 每张卡的图：带着运动的是跑鞋那张，照模板来的用模板问的那一类，其余是一本笔记。 */
const TEMPLATE_ART: Record<string, string> = { sleep_review: 'night-moon', week_review: 'log-week', food_recovery: 'food-rice-bowl', next_week: 'data-training-load' };
const artOf = (task: AiTaskSummary): string => {
  if (task.workout_count) return AI_TASK_CATEGORY_META.workout.art;
  const known = TEMPLATE_ART[task.template_id ?? ''];
  if (known) return known;
  const only = task.categories?.length === 1 ? AI_TASK_CATEGORY_META[task.categories[0] as keyof typeof AI_TASK_CATEGORY_META] : undefined;
  return only?.art ?? 'log-notebook';
};
const recent = computed(() => shown.value.filter((task) => !stale(task)));
const earlier = computed(() => shown.value.filter(stale));
const help = computed(() => [h.value.tasksIntro, h.value.selectHint,
  ...(earlier.value.length ? [`${h.value.earlier(earlier.value.length)}\n${h.value.earlierHint}`] : [])]);
const error = ref<string | null>(null);
/* 「已导出 / 已导入」说完就收，不一直占着列表上面那一行。 */
const notice = ref<string | null>(null);
let noticeTimer = 0;
const say = (text: string) => {
  notice.value = text;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { notice.value = null; }, 6000);
};
/** 每个动作开始时先撤掉上一次的报错；自己出错了再写上。 */
const attempt = async (action: () => Promise<void>) => {
  error.value = null;
  try { await action(); } catch (e) { error.value = toUserMessage(e, ''); }
};

/* —— 以前的问法：翻出来、挑一版填回总页的输入框。先读好再展开，展开时高度一次到位 —— */
const history = ref<{ id: string; versions: AiPromptVersion[] | null } | null>(null);
let historySeq = 0;
const toggleHistory = async (id: string) => {
  const mine = ++historySeq;
  if (history.value?.id === id) { history.value = null; return; }
  const versions = await backend.aiPromptVersions(id).catch(() => null);
  if (mine === historySeq) history.value = { id, versions };
};
const useVersion = async (task: AiTaskSummary, prompt: string) => {
  if (task.id !== draft.value.id) await loadTask(task.id).catch(() => undefined);
  setPrompt(prompt);
  await router.push('/ai');
};

/* —— .zbprompt：导出到桌面「ZeppBridge AI」并在文件夹里点出来；导入选一个文件 —— */
const exportPrompt = (task: AiTaskSummary) => attempt(async () => {
  const path = await backend.aiPromptExport(task.id);
  say(lib.value.exported(path));
  await revealInFolder(path).catch(() => undefined);
});
const importPrompt = () => attempt(async () => {
  const { open: pick } = await import('@tauri-apps/plugin-dialog');
  const path = await pick({ multiple: false, directory: false, filters: [{ name: lib.value.fileFilter, extensions: ['zbprompt', 'json'] }] });
    if (typeof path !== 'string') return;
    const task = await backend.aiPromptImport(path);
    category.value = null;
    await loadTaskList();
    say(lib.value.imported(task.title));
});

const sel = useTaskSelection();
/* 挑选中换了筛选：看不见的卡不能还算选中，否则「删除 N 个」会把它们一起删掉。 */
watch(shown, (list) => sel.keepOnly(new Set(list.map((task) => task.id))));
const onCardClick = (id: string) => {
  if (sel.consumeClick()) return;
  // 挑选中用键盘按 Enter / 空格：选上 / 取消。
  if (sel.selecting.value) { sel.toggle(id); return; }
  void open(id);
};

const open = async (id: string) => {
  if (id !== draft.value.id) await loadTask(id).catch(() => undefined);
  await router.push('/ai');
};
const fresh = async () => {
  resetDraft();
  await router.push('/ai');
};

/* —— 改名：卡上就地变输入框，光标直接在里面、原来的名字选中；回车 / 失焦确认，Esc 放弃（不关掉整张大卡） —— */
const renaming = ref<string | null>(null);
const focusName = (vnode: VNode) => { const el = vnode.el as HTMLInputElement; el.focus({ preventScroll: true }); el.select(); };
const commitRename = async (task: AiTaskSummary, event: Event) => {
  if (renaming.value !== task.id) return;
  renaming.value = null;
  const title = (event.target as HTMLInputElement).value.trim();
  if (!title || title === task.title) return;
  await attempt(async () => {
    const full = await backend.aiTaskGet(task.id);
    await backend.aiTaskSave({ ...full, title });
    if (draft.value.id === task.id) setTitle(title);
    await loadTaskList();
  });
};

const togglePin = (task: AiTaskSummary) => attempt(async () => {
  await backend.aiTaskSetPinned(task.id, !task.pinned);
  await loadTaskList();
});

/* —— 删除 + 撤销（一张或一批，撤销都是原样放回去） —— */
const removed = ref<Array<{ task: AiTask; pinned: boolean }> | null>(null);
let undoTimer = 0;
const offerUndo = (items: Array<{ task: AiTask; pinned: boolean }>) => {
  removed.value = items.length ? items : null;
  window.clearTimeout(undoTimer);
  undoTimer = window.setTimeout(() => { removed.value = null; }, 6000);
};
const removedText = computed(() => {
  const items = removed.value ?? [];
  return items.length === 1 ? h.value.removed(items[0]!.task.title) : h.value.removedMany(items.length);
});
const remove = (task: AiTaskSummary) => attempt(async () => {
  const full = await backend.aiTaskGet(task.id);
  await deleteTask(task.id);
  offerUndo([{ task: full, pinned: !!task.pinned }]);
});
const removeSelected = () => attempt(async () => {
  const ids = [...sel.selected.value];
  if (!ids.length) return;
  const gone = await backend.aiTaskDeleteMany(ids);
  if (gone.some((item) => item.task.id === draft.value.id)) resetDraft();
  sel.exit();
  await loadTaskList();
  offerUndo(gone);
});
const undo = async () => {
  const items = removed.value;
  removed.value = null;
  window.clearTimeout(undoTimer);
  if (!items) return;
  await attempt(async () => {
    await backend.aiTaskRestore(items);
    await loadTaskList();
  });
};
onBeforeUnmount(() => { window.clearTimeout(undoTimer); window.clearTimeout(noticeTimer); });
</script>

<template>
  <section class="page ai-sub-page story" aria-labelledby="ai-tasks-title">
    <PageHeader title-id="ai-tasks-title" :title="h.tasksTitle">
      <template #title><ExplainTitle heading :title="h.tasksTitle" :detail="help" /></template>
      <span class="head-acts">
        <button type="button" class="button" @click="importPrompt">{{ lib.importPrompt }}</button>
        <button type="button" class="button primary" @click="fresh"><Icon name="plus" :size="15" />{{ h.newTask }}</button>
      </span>
    </PageHeader>
    <SegmentTrack v-if="taskList.length > 1 && present.length > 1" class="category-filter" :items="filters" :model-value="category ?? ALL"
      :aria-label="lib.filterLabel" @update:model-value="category = $event === ALL ? null : $event" />
    <FoldTransition><div v-if="notice" class="message-fold" role="status"><p class="ai-message notice"><Icon name="check" :size="14" /><span>{{ notice }}</span></p></div></FoldTransition>
    <FoldTransition><div v-if="libraryError || error" class="message-fold" role="alert"><p class="ai-message"><Icon name="warning" :size="14" /><span>{{ libraryError || error }}</span></p></div></FoldTransition>
    <div v-if="!taskList.length" class="ai-panel ai-empty">{{ h.tasksEmpty }}</div>
    <div v-else-if="!shown.length" class="ai-panel ai-empty">{{ lib.noMatch }}</div>
    <template v-for="(group, gi) in [recent, earlier]" :key="gi">
      <component :is="gi === 0 ? 'div' : 'details'" v-if="group.length" :class="['task-group', { earlier: gi === 1 }]">
        <summary v-if="gi === 1"><Icon name="chevron-right" :size="14" />{{ h.earlier(group.length) }}</summary>
        <TransitionGroup tag="ul" name="task" class="task-grid" @before-leave="holdRowInPlace">
          <li v-for="task in group" :key="task.id" :data-task-id="task.id"
            :class="['task-card', { current: task.id === draft.id, pinned: task.pinned, selecting: sel.selecting.value, selected: sel.selected.value.has(task.id) }]"
            @pointerdown="sel.down($event, task.id)">
            <input v-if="renaming === task.id" class="ai-input rename" type="text" :value="task.title" maxlength="120" :aria-label="h.rename" @vue:mounted="focusName"
              @blur="commitRename(task, $event)" @keydown.enter="keyDone($event, () => commitRename(task, $event))" @keydown.esc="keyDone($event, () => { renaming = null; }, { stop: true })" />
            <button type="button" :class="['open', { under: renaming === task.id }]" :aria-pressed="sel.selecting.value ? sel.selected.value.has(task.id) : undefined" @click="onCardClick(task.id)">
              <ObjectArt :name="artOf(task)" :size="44" flat />
              <strong>{{ task.title }}</strong>
              <span class="meta">
                <time>{{ when(task.updated_at) }}</time>
                <span v-if="task.workout_count" class="tag"><Icon name="run" :size="12" />{{ task.workout_count }}</span>
                <span v-if="task.id === draft.id" class="tag current-tag"><Icon name="check" :size="12" />{{ h.current }}</span>
              </span>
            </button>
            <span v-if="!sel.selecting.value" class="acts">
              <TaskAct glyph="pin" :label="task.pinned ? h.unpin : h.pin" :on="task.pinned" :aria-pressed="!!task.pinned" @click="togglePin(task)" />
              <TaskAct glyph="rename" :label="h.rename" @click="renaming = task.id" />
              <TaskAct glyph="history" :label="lib.history" :on="history?.id === task.id" :aria-expanded="history?.id === task.id" @click="toggleHistory(task.id)" />
              <TaskAct glyph="share" :label="lib.exportPrompt" @click="exportPrompt(task)" />
              <TaskAct glyph="trash" :label="h.remove" danger @click="remove(task)" />
            </span>
            <FoldTransition><PromptHistory v-if="history?.id === task.id && !sel.selecting.value" :versions="history.versions" @use="useVersion(task, $event)" /></FoldTransition>
          </li>
        </TransitionGroup>
      </component>
    </template>
    <Teleport to="body">
      <Transition name="undo-pill">
        <div v-if="sel.selecting.value" class="select-bar glass-control" role="toolbar">
          <button v-if="earlier.length" type="button" class="pill-button quiet" @click="sel.selectAll(earlier.map((task) => task.id))">{{ h.selectEarlier }}</button>
          <button type="button" class="pill-button danger" :disabled="!sel.count.value" @click="removeSelected"><Icon name="trash" :size="13" />{{ h.deleteMany(sel.count.value) }}</button>
          <button type="button" class="pill-button quiet" @click="sel.exit()">{{ h.doneSelecting }}</button>
        </div>
      </Transition>
      <Transition name="undo-pill">
        <div v-if="removed" class="undo-toast glass-control" role="status">
          <span>{{ removedText }}</span>
          <button type="button" class="pill-button" @click="undo"><Icon name="undo" :size="13" />{{ h.undo }}</button>
        </div>
      </Transition>
    </Teleport>
  </section>
</template>

<style scoped src="./aiPage.css"></style>
<style scoped>
.task-group + .task-group { margin-top: 18px; }
/* 两个按钮一起换行，不拆成上下两截。 */
.head-acts { display: inline-flex; flex-wrap: wrap; gap: 8px; }
.head-acts .button { min-height: 40px; }
.category-filter { max-width: 100%; margin: 0 0 16px; }
.notice { color: var(--muted); }
/* 外边距收在折叠的那一层里面，展开收起时高度才连着走。 */
.message-fold { display: grid; }
.message-fold .ai-message { margin: 0 0 12px; }
/* 单列列表：一个任务一张圆角小卡，卡与卡之间留缝（10-13：以前是贴满整宽的直角行，上下两条线、左右顶到边，看着生硬、像出界）。
   正在用的那个标题是品牌绿，置顶的左边一道绿色短条（收在卡里面）。 */
.task-grid { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; margin: 0; padding: 0; list-style: none; }
.task-card { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 8px; padding: 14px 14px 14px 20px;
  border: 1px solid var(--mat-line); border-radius: 20px; background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.task-card:hover { background: color-mix(in srgb, var(--ink) 4%, var(--mat-card)); }
.task-card.current { border-color: color-mix(in srgb, var(--accent) 35%, var(--mat-line)); }
.task-card.current .open strong { color: var(--accent); }
/* 挂在标题那一行上：展开以前的问法时短条不跟着跑到卡中间。 */
.task-card.pinned .open::before { content: ''; position: absolute; top: 50%; left: -12px; width: 3px; height: 22px; border-radius: 3px; background: var(--accent); translate: 0 -50%; }
.open { position: relative; display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 4px 16px; min-width: 0; padding: 2px 0; border: 0; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.open .object-art { grid-row: 1 / 3; align-self: center; }
.open strong { align-self: end; overflow: hidden; font-size: var(--fs-lg); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
/* 原来那两行字留着占位、只是看不见，输入框叠在同一格：改名时卡的高度不变，下面的卡一动不动。 */
.rename, .open { grid-area: 1 / 1; }
.rename { z-index: 1; width: auto; margin-inline-start: 60px; font-weight: 650; }
.open.under { visibility: hidden; }
.open.under .object-art { visibility: visible; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.tag { display: inline-flex; align-items: center; gap: 4px; }
.current-tag { color: var(--accent); }
.acts { display: flex; gap: 8px; }
.earlier summary { display: flex; align-items: center; gap: 8px; width: fit-content; margin-bottom: 12px; color: var(--muted); font-size: var(--fs-sm); cursor: pointer; list-style: none; }
.earlier summary::-webkit-details-marker { display: none; }
/* 折叠区默认裁掉自己以外的东西，选中那张的绿框和投影会被切掉一圈：往外多留一点。 */
.earlier::details-content { overflow-clip-margin: 32px; }
.earlier summary :deep(svg) { transition: rotate 300ms cubic-bezier(.4, .6, .2, 1); }
.earlier[open] summary :deep(svg) { rotate: 90deg; }
/* 挑选中：没选的卡沉下去一点、淡一点，选上的浮起发亮（只动 transform / opacity / 阴影）。 */
.task-card { transition: translate 260ms cubic-bezier(.3, 1.3, .5, 1), scale 260ms cubic-bezier(.3, 1.3, .5, 1), opacity 200ms ease, box-shadow 200ms ease; touch-action: pan-y; }
.task-card.selecting { scale: .97; opacity: .72; cursor: pointer; user-select: none; }
.task-card.selecting.selected { scale: 1; translate: 0 -3px; opacity: 1; border-radius: 14px; background: color-mix(in srgb, var(--accent) 10%, var(--mat-card));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 70%, transparent), 0 18px 34px -16px color-mix(in srgb, var(--accent) 55%, rgb(var(--drop) / calc(.7 * var(--drop-k)))); }
.select-bar { position: fixed; z-index: 60; left: 50%; bottom: 28px; display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 999px; translate: -50% 0; }
.pill-button.danger { color: var(--danger); }
.pill-button.danger:disabled { opacity: .45; }
/* 放在 .task-card 自己的过渡后面才压得过它。补位走的是 transform（TransitionGroup 写的），不列进来就不会动、直接跳。 */
.task-enter-active, .task-leave-active, .task-move { transition: opacity 300ms ease, translate 420ms cubic-bezier(.4, .6, .2, 1), transform 420ms cubic-bezier(.4, .6, .2, 1); }
.task-enter-from, .task-leave-to { opacity: 0; translate: 0 8px; }
@media (prefers-reduced-motion: reduce) { .earlier summary :deep(svg), .task-card, .task-enter-active, .task-leave-active, .task-move { transition: none; } }
.undo-toast { position: fixed; z-index: 60; left: 50%; bottom: 28px; display: flex; align-items: center; gap: 14px; padding: 8px 8px 8px 18px; border-radius: 999px; color: var(--ink); font-size: var(--fs-sm); translate: -50% 0; }
.undo-pill-enter-active { transition: translate 420ms cubic-bezier(.4, .6, .2, 1); }
.undo-pill-leave-active { transition: translate 260ms ease-in; }
.undo-pill-enter-from, .undo-pill-leave-to { translate: -50% calc(100% + 40px); }
/* 窄窗口：长任务名折成两行；再窄时五枚按钮换到标题下面一行。 */
@media (max-width: 860px) { .open strong { white-space: normal; } }
@media (max-width: 640px) { .task-card { grid-template-columns: minmax(0, 1fr); row-gap: 6px; } .acts { justify-content: flex-end; } }
</style>

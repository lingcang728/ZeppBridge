<script setup lang="ts">
/**
 * 已保存的任务（/ai/tasks，从任务名胶囊右边那一格长出来）。以前是一个下拉列表。
 *
 * - 每个任务一张卡：点卡接着用这个任务、回到总页；卡上改名（就地输入框）、置顶、删除。
 * - 删除后底部出一枚「撤销」胶囊（6 秒），撤销就是把删掉的那份原样存回去。
 * - 批量删除（第四轮 1D·D7）：长按一张卡进入挑选——没选的卡沉下去、选上的浮起发亮，按住拖过连着选，Esc / 「完成」退出；
 *   底部玻璃条「删除 N 个」「全选更早的」。一次写锁、一个事务删完（ai_task_delete_many），撤销把删掉的几份原样存回。
 * - 置顶的排在最前；没置顶、30 天没动过的收进「更早」折叠组，不删除。
 * - 只有交给过 AI 的任务才会被保存（交给 AI 那一下才存），同模板、同范围、同一句问题会更新原来那一条
 *   （后端 save_ai_task 去重）。
 * - Prompt 库（批次 7）：按数据类别筛；每张卡能翻出以前的问法（改掉的提示词都留着）；
 *   导出 / 导入 `.zbprompt`——只带问法和类别，不带运动、日子、备注、附件。导入的也落在这一页。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { keyDone } from '../../lib/ime';
import PageHeader from '../../components/PageHeader.vue';
import Icon from '../../components/Icon.vue';
import { useAiHub } from '../../composables/ai/useAiHub';
import { useAiTaskDraft } from '../../composables/useAiTaskDraft';
import { useAiTaskLibrary } from '../../composables/useAiTaskLibrary';
import { useTaskSelection } from '../../composables/ai/useTaskSelection';
import { useHubText } from '../../components/ai/hub/hub.i18n';
import { backend, toUserMessage } from '../../lib/bridge';
import type { AiTask, AiTaskSummary } from '../../lib/bridge/types';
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
const recent = computed(() => shown.value.filter((task) => !stale(task)));
const earlier = computed(() => shown.value.filter(stale));
const error = ref<string | null>(null);
const notice = ref<string | null>(null);

/* —— 以前的问法：翻出来、挑一版填回总页的输入框 —— */
const historyOf = ref<string | null>(null);
const useVersion = async (task: AiTaskSummary, prompt: string) => {
  if (task.id !== draft.value.id) await loadTask(task.id).catch(() => undefined);
  setPrompt(prompt);
  await router.push('/ai');
};

/* —— .zbprompt：导出到桌面「ZeppBridge AI」并在文件夹里点出来；导入选一个文件 —— */
const exportPrompt = async (task: AiTaskSummary) => {
  try {
    const path = await backend.aiPromptExport(task.id);
    notice.value = lib.value.exported(path);
    await revealInFolder(path).catch(() => undefined);
  } catch (e) { error.value = toUserMessage(e, ''); }
};
const importPrompt = async () => {
  try {
    const { open: pick } = await import('@tauri-apps/plugin-dialog');
    const path = await pick({ multiple: false, directory: false, filters: [{ name: lib.value.fileFilter, extensions: ['zbprompt', 'json'] }] });
    if (typeof path !== 'string') return;
    const task = await backend.aiPromptImport(path);
    category.value = null;
    await loadTaskList();
    notice.value = lib.value.imported(task.title);
  } catch (e) { error.value = toUserMessage(e, ''); }
};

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

/* —— 改名：卡上就地变输入框，回车 / 失焦确认，Esc 放弃 —— */
const renaming = ref<string | null>(null);
const commitRename = async (task: AiTaskSummary, event: Event) => {
  if (renaming.value !== task.id) return;
  renaming.value = null;
  const title = (event.target as HTMLInputElement).value.trim();
  if (!title || title === task.title) return;
  try {
    const full = await backend.aiTaskGet(task.id);
    await backend.aiTaskSave({ ...full, title });
    if (draft.value.id === task.id) setTitle(title);
    await loadTaskList();
  } catch (e) { error.value = toUserMessage(e, ''); }
};

const togglePin = async (task: AiTaskSummary) => {
  try {
    await backend.aiTaskSetPinned(task.id, !task.pinned);
    await loadTaskList();
  } catch (e) { error.value = toUserMessage(e, ''); }
};

/* —— 删除 + 撤销（一张或一批，撤销都是原样存回去） —— */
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
const remove = async (task: AiTaskSummary) => {
  try {
    const full = await backend.aiTaskGet(task.id);
    await deleteTask(task.id);
    offerUndo([{ task: full, pinned: !!task.pinned }]);
  } catch (e) { error.value = toUserMessage(e, ''); }
};
const removeSelected = async () => {
  const ids = [...sel.selected.value];
  if (!ids.length) return;
  try {
    const gone = await backend.aiTaskDeleteMany(ids);
    if (gone.some((item) => item.task.id === draft.value.id)) resetDraft();
    sel.exit();
    await loadTaskList();
    offerUndo(gone);
  } catch (e) { error.value = toUserMessage(e, ''); }
};
const undo = async () => {
  const items = removed.value;
  removed.value = null;
  window.clearTimeout(undoTimer);
  if (!items) return;
  try {
    for (const item of items) {
      await backend.aiTaskSave(item.task);
      if (item.pinned) await backend.aiTaskSetPinned(item.task.id, true);
    }
    await loadTaskList();
  } catch (e) { error.value = toUserMessage(e, ''); }
};
onBeforeUnmount(() => window.clearTimeout(undoTimer));
</script>

<template>
  <section class="page ai-sub-page story" aria-labelledby="ai-tasks-title">
    <PageHeader title-id="ai-tasks-title" :title="h.tasksTitle" :intro="h.tasksIntro">
      <button type="button" class="pill-button quiet" @click="importPrompt"><Icon name="download" :size="13" />{{ lib.importPrompt }}</button>
      <button type="button" class="pill-button" @click="fresh"><Icon name="plus" :size="13" />{{ h.newTask }}</button>
    </PageHeader>
    <div v-if="taskList.length > 1 && present.length > 1" class="category-filter" role="group" :aria-label="lib.filterLabel">
      <button type="button" :class="['chip', { on: !category }]" :aria-pressed="!category" @click="category = null">{{ lib.all }}</button>
      <button v-for="c in present" :key="c" type="button" :class="['chip', { on: category === c }]" :aria-pressed="category === c"
        :style="{ '--tint': AI_TASK_CATEGORY_META[c].tint }" @click="category = category === c ? null : c">
        <Icon :name="AI_TASK_CATEGORY_META[c].icon" :size="12" />{{ aiTaskTextFor(AI_TASK_CATEGORY_META[c].labelCode) }}
      </button>
    </div>
    <p v-if="notice" class="ai-message notice" role="status"><Icon name="check" :size="14" /><span>{{ notice }}</span></p>
    <p v-if="taskList.length > 1 && !sel.selecting.value" class="select-hint">{{ h.selectHint }}</p>
    <p v-if="libraryError || error" class="ai-message" role="alert"><Icon name="warning" :size="14" /><span>{{ libraryError || error }}</span></p>
    <div v-if="!taskList.length" class="ai-panel ai-empty">{{ h.tasksEmpty }}</div>
    <div v-else-if="!shown.length" class="ai-panel ai-empty">{{ lib.noMatch }}</div>
    <template v-for="(group, gi) in [recent, earlier]" :key="gi">
      <component :is="gi === 0 ? 'div' : 'details'" v-if="group.length" :class="['task-group', { earlier: gi === 1 }]">
        <summary v-if="gi === 1"><Icon name="chevron-right" :size="14" />{{ h.earlier(group.length) }}<small>{{ h.earlierHint }}</small></summary>
        <TransitionGroup tag="ul" name="task" class="task-grid">
          <li v-for="task in group" :key="task.id" :data-task-id="task.id"
            :class="['task-card', { current: task.id === draft.id, pinned: task.pinned, selecting: sel.selecting.value, selected: sel.selected.value.has(task.id), expanded: historyOf === task.id }]"
            @pointerdown="sel.down($event, task.id)">
            <input v-if="renaming === task.id" class="ai-input rename" type="text" :value="task.title" maxlength="120" :aria-label="h.rename"
              @blur="commitRename(task, $event)" @keydown.enter="keyDone($event, () => commitRename(task, $event))" @keydown.esc="keyDone($event, () => { renaming = null; })" />
            <button v-else type="button" class="open" :aria-pressed="sel.selecting.value ? sel.selected.value.has(task.id) : undefined" @click="onCardClick(task.id)">
              <strong>{{ task.title }}</strong>
              <span class="meta">
                <time>{{ when(task.updated_at) }}</time>
                <span v-if="task.workout_count" class="tag"><Icon name="run" :size="12" />{{ task.workout_count }}</span>
                <span v-if="task.id === draft.id" class="tag current-tag"><Icon name="check" :size="12" />{{ h.current }}</span>
              </span>
            </button>
            <span v-if="!sel.selecting.value" class="acts">
              <button type="button" :class="['act', { on: task.pinned }]" :title="task.pinned ? h.unpin : h.pin" :aria-label="task.pinned ? h.unpin : h.pin" :aria-pressed="!!task.pinned" @click="togglePin(task)"><Icon name="pin" :size="14" /></button>
              <button type="button" class="act" :title="h.rename" :aria-label="h.rename" @click="renaming = task.id"><Icon name="edit" :size="14" /></button>
              <button type="button" :class="['act', { on: historyOf === task.id }]" :title="lib.history" :aria-label="lib.history" :aria-expanded="historyOf === task.id"
                @click="historyOf = historyOf === task.id ? null : task.id"><Icon name="clock" :size="14" /></button>
              <button type="button" class="act" :title="lib.exportPrompt" :aria-label="lib.exportPrompt" @click="exportPrompt(task)"><Icon name="export" :size="14" /></button>
              <button type="button" class="act danger" :title="h.remove" :aria-label="h.remove" @click="remove(task)"><Icon name="trash" :size="14" /></button>
            </span>
            <PromptHistory v-if="historyOf === task.id && !sel.selecting.value" :task-id="task.id" @use="useVersion(task, $event)" />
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
.task-card.expanded.pinned::before { top: 26px; }
.category-filter { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; }
.category-filter .chip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border: 1px solid var(--mat-line); border-radius: 999px;
  background: var(--mat-card); color: var(--muted); font: inherit; font-size: var(--fs-xs); cursor: pointer; }
.category-filter .chip :deep(svg) { color: var(--tint, currentColor); }
.category-filter .chip.on { border-color: color-mix(in srgb, var(--accent) 40%, var(--mat-line)); color: var(--ink); font-weight: 600; }
.notice { color: var(--muted); }
/* 单列列表：一个任务一张圆角小卡，卡与卡之间留缝（10-13：以前是贴满整宽的直角行，上下两条线、左右顶到边，看着生硬、像出界）。
   正在用的那个标题是品牌绿，置顶的左边一道绿色短条（收在卡里面）。 */
.task-grid { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0; padding: 0; list-style: none; }
.task-card { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 14px 10px 14px 20px;
  border: 1px solid var(--mat-line); border-radius: 18px; background: var(--mat-card); box-shadow: var(--mat-rim); }
.task-card:hover { background: color-mix(in srgb, var(--ink) 4%, var(--mat-card)); }
.task-card.current { border-color: color-mix(in srgb, var(--accent) 35%, var(--mat-line)); }
.task-card.current .open strong { color: var(--accent); }
.task-card.pinned::before { content: ''; position: absolute; top: 50%; left: 8px; width: 3px; height: 22px; border-radius: 3px; background: var(--accent); translate: 0 -50%; }
.open { display: grid; gap: 6px; min-width: 0; padding: 2px 0; border: 0; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.open strong { overflow: hidden; font-size: var(--fs-md); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.rename { width: 100%; font-weight: 650; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--subtle); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
.tag { display: inline-flex; align-items: center; gap: 4px; }
.current-tag { color: var(--accent); }
.acts { display: flex; gap: 2px; opacity: .55; transition: opacity var(--dur-base) ease; }
.task-card:hover .acts, .task-card:focus-within .acts { opacity: 1; }
.act { display: grid; width: 30px; height: 30px; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; }
.act:hover { background: var(--glass-press); color: var(--ink); }
.act.on { color: var(--accent); }
.act.danger:hover { color: var(--danger); }
.earlier summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-bottom: 12px; color: var(--muted); font-size: var(--fs-xs); cursor: pointer; list-style: none; }
.earlier summary::-webkit-details-marker { display: none; }
.earlier summary small { color: var(--subtle); font-size: var(--fs-2xs); }
.earlier[open] summary :deep(svg) { rotate: 90deg; }
.task-enter-active, .task-leave-active, .task-move { transition: opacity 300ms ease, translate 420ms cubic-bezier(.4, .6, .2, 1); }
.task-enter-from, .task-leave-to { opacity: 0; translate: 0 8px; }
.task-leave-active { position: absolute; width: 100%; }
/* 挑选中：没选的卡沉下去一点、淡一点，选上的浮起发亮（只动 transform / opacity / 阴影）。 */
.select-hint { margin: -6px 0 14px; color: var(--subtle); font-size: var(--fs-2xs); }
.task-card { transition: translate 260ms cubic-bezier(.3, 1.3, .5, 1), scale 260ms cubic-bezier(.3, 1.3, .5, 1), opacity 200ms ease, box-shadow 200ms ease; touch-action: pan-y; }
.task-card.selecting { scale: .97; opacity: .72; cursor: pointer; user-select: none; }
.task-card.selecting.selected { scale: 1; translate: 0 -3px; opacity: 1; border-radius: 14px; background: color-mix(in srgb, var(--accent) 10%, var(--mat-card));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 70%, transparent), 0 18px 34px -16px color-mix(in srgb, var(--accent) 55%, rgb(var(--drop) / calc(.7 * var(--drop-k)))); }
.select-bar { position: fixed; z-index: 60; left: 50%; bottom: 28px; display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 999px; translate: -50% 0; }
.pill-button.danger { color: var(--danger); }
.pill-button.danger:disabled { opacity: .45; }
@media (prefers-reduced-motion: reduce) { .task-card { transition: none; } }
.undo-toast { position: fixed; z-index: 60; left: 50%; bottom: 28px; display: flex; align-items: center; gap: 14px; padding: 8px 8px 8px 18px; border-radius: 999px; color: var(--ink); font-size: var(--fs-sm); translate: -50% 0; }
.undo-pill-enter-active { transition: translate 420ms cubic-bezier(.4, .6, .2, 1); }
.undo-pill-leave-active { transition: translate 260ms ease-in; }
.undo-pill-enter-from, .undo-pill-leave-to { translate: -50% calc(100% + 40px); }
</style>

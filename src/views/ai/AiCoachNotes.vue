<script setup lang="ts">
/**
 * 教练档案（/ai/memory，批次 7，AI 记忆收件箱）。
 *
 * 上面是等你确认的（AI 经 MCP 提议的），每条「记住 / 不要」，不放心可以先改了再记；
 * 下面是记住的，旧的在前，每条写明谁写的、哪天记下，能改能删；最下面自己加一条。
 * 只有记住的会交给 AI（MCP 的 get_athlete_profile、交给 AI 的 .md）。右上角导出一份 Markdown。
 */
import { nextTick, onActivated, onBeforeUnmount, onMounted, ref, type VNode } from 'vue';
import FoldTransition from '../../components/FoldTransition.vue';
import { foldIn, foldOut, foldResize } from '../../lib/motion/foldBox';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { keyDone } from '../../lib/ime';
import PageHeader from '../../components/PageHeader.vue';
import { useCoachNotes } from '../../composables/useCoachNotes';
import { useCoachNotesText } from '../../components/coachNotes/coachNotes.i18n';
import { noteDay } from '../../lib/coachNotes/markdown';
import type { CoachNote } from '../../types/coachNotes';
import { confirmDialog } from '../../composables/useConfirm';

defineOptions({ name: 'AiCoachNotes' });
const t = useCoachNotesText();
const store = useCoachNotes();
const { notes, busy, error } = store;

onMounted(() => { void store.load(); });
onActivated(() => { void store.load(); });

/** 正在改的那一条（id）和草稿。 */
const editing = ref<number | null>(null);
const editText = ref('');
const draft = ref('');
const notice = ref<string | null>(null);
/* 「已存到桌面」说完就收，不一直占着。 */
let noticeTimer = 0;
const say = (text: string) => {
  notice.value = text;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { notice.value = null; }, 6000);
};
onBeforeUnmount(() => window.clearTimeout(noticeTimer));
const root = ref<HTMLElement | null>(null);
/* 记住 / 不要 / 删掉 / 加一条：那一行自己展开或收起，下面的跟着让位，不硬跳。 */
const rowIn = (el: Element, done: () => void) => foldIn(el, done, { padded: true });
const rowOut = (el: Element, done: () => void) => foldOut(el, done, { padded: true, even: true });
const day = (note: CoachNote) => displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric' }).format(parseDisplayDate(noteDay(note)));

const by = (note: CoachNote) => (note.source === 'mcp' ? t.value.byAi(note.source_name) : t.value.byUser);
const swapEdit = (rowId: number, to: number | null) => foldResize(
  () => root.value?.querySelector<HTMLElement>(`[data-note="${rowId}"]`),
  async () => { editing.value = to; await nextTick(); },
);
const startEdit = (note: CoachNote) => { editText.value = note.text; void swapEdit(note.id, note.id); };
const cancelEdit = (note: CoachNote) => { void swapEdit(note.id, null); };
/** 点了「改」，光标直接进框、停在句尾。 */
const focusEdit = (vnode: VNode) => {
  const box = vnode.el as HTMLTextAreaElement;
  box.focus({ preventScroll: true });
  box.setSelectionRange(box.value.length, box.value.length);
};
const saveEdit = async (note: CoachNote, thenAccept = false) => {
  if (!editText.value.trim()) return;
  if (editText.value.trim() !== note.text && !(await store.edit(note.id, editText.value))) return;
  // 先收起输入框再记住：不然这一条挪到「记住的」里时还带着输入框闪一下。
  void swapEdit(note.id, null);
  if (thenAccept) await store.decide(note.id, true);
};
const remove = async (note: CoachNote) => {
  if (!(await confirmDialog({ text: t.value.removeConfirm, confirm: 'delete', danger: true }))) return;
  await store.remove(note.id);
};
const add = async () => {
  if (!draft.value.trim()) return;
  if (await store.add(draft.value)) draft.value = '';
};
const exportFile = async () => {
  notice.value = null;
  if (await store.exportMarkdown()) say(t.value.exported);
};
</script>

<template>
  <section ref="root" class="page ai-sub-page story" aria-labelledby="coach-notes-title">
    <PageHeader title-id="coach-notes-title" :title="t.title" :intro="t.lead">
      <button type="button" class="pill-button quiet" :disabled="busy || !notes?.accepted.length" @click="exportFile">{{ t.export }}</button>
    </PageHeader>
    <p v-if="error" class="ai-panel ai-empty" role="alert">{{ error }}</p>
    <FoldTransition><p v-if="notice" class="cn-notice" role="status">{{ notice }}</p></FoldTransition>

    <template v-if="notes || error">
    <FoldTransition even>
    <div v-if="notes?.proposed.length"><article class="ai-panel cn-panel">
      <header class="cn-head"><strong>{{ t.inbox }}</strong><span>{{ t.inboxHint }}</span></header>
      <TransitionGroup tag="ul" class="cn-list" :css="false" @enter="rowIn" @leave="rowOut">
        <li v-for="note in notes.proposed" :key="note.id" :data-note="note.id" class="cn-row is-proposed">
          <template v-if="editing === note.id">
            <textarea v-model="editText" rows="3" maxlength="500" :aria-label="t.edit" @vue:mounted="focusEdit" @keydown.esc="keyDone($event, () => cancelEdit(note), { stop: true })"></textarea>
            <div class="cn-actions">
              <button type="button" class="pill-button quiet" @click="cancelEdit(note)">{{ t.cancel }}</button>
              <button type="button" class="pill-button" :disabled="busy || !editText.trim()" @click="saveEdit(note, true)">{{ t.remember }}</button>
            </div>
          </template>
          <template v-else>
            <p class="cn-text">{{ note.text }}</p>
            <div class="cn-actions">
              <small class="cn-meta">{{ by(note) }}</small>
              <button type="button" class="cn-link" @click="startEdit(note)">{{ t.edit }}</button>
              <button type="button" class="pill-button quiet" :disabled="busy" @click="store.decide(note.id, false)">{{ t.reject }}</button>
              <button type="button" class="pill-button" :disabled="busy" @click="store.decide(note.id, true)">{{ t.remember }}</button>
            </div>
          </template>
        </li>
      </TransitionGroup>
    </article></div>
    </FoldTransition>

    <article class="ai-panel cn-panel">
      <header class="cn-head"><strong>{{ t.kept }}</strong></header>
      <TransitionGroup tag="ul" class="cn-list" :css="false" @enter="rowIn" @leave="rowOut">
        <li v-for="note in notes?.accepted ?? []" :key="note.id" :data-note="note.id" class="cn-row">
          <template v-if="editing === note.id">
            <textarea v-model="editText" rows="3" maxlength="500" :aria-label="t.edit" @vue:mounted="focusEdit" @keydown.esc="keyDone($event, () => cancelEdit(note), { stop: true })"></textarea>
            <div class="cn-actions">
              <button type="button" class="pill-button quiet" @click="cancelEdit(note)">{{ t.cancel }}</button>
              <button type="button" class="pill-button" :disabled="busy || !editText.trim()" @click="saveEdit(note)">{{ t.save }}</button>
            </div>
          </template>
          <template v-else>
            <p class="cn-text">{{ note.text }}</p>
            <div class="cn-actions">
              <small class="cn-meta">{{ by(note) }} · {{ t.since(day(note)) }}</small>
              <button type="button" class="cn-link" @click="startEdit(note)">{{ t.edit }}</button>
              <button type="button" class="cn-link is-danger" :disabled="busy" @click="remove(note)">{{ t.remove }}</button>
            </div>
          </template>
        </li>
      </TransitionGroup>
      <FoldTransition even><p v-if="notes && !notes.accepted.length" class="cn-empty">{{ t.keptEmpty }}</p></FoldTransition>
      <form class="cn-add" @submit.prevent="add">
        <textarea v-model="draft" rows="2" maxlength="500" :aria-label="t.add" :placeholder="t.addPlaceholder"></textarea>
        <button type="submit" class="pill-button" :disabled="busy || !draft.trim()">{{ t.add }}</button>
      </form>
    </article>
    </template>
  </section>
</template>

<style scoped src="./aiPage.css"></style>
<style scoped>
.cn-notice { margin: 0; color: var(--accent); font-size: var(--fs-sm); }
.cn-panel { gap: 12px; }
.cn-head { display: grid; gap: 4px; }
.cn-head strong { color: var(--ink); font-size: var(--fs-md); font-weight: 600; }
.cn-head span, .cn-empty { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
/* 第一行的留白用列表往上收来抵，不给它单独的内边距：删掉第一行时，第二行不会再跳一下。 */
.cn-list { display: grid; margin: -10px 0 0; padding: 0; list-style: none; }
.cn-row { display: grid; gap: 6px; padding: 12px 0; border-top: 1px solid var(--mat-line); }
.cn-row:first-child { border-top-color: transparent; }
.cn-text { margin: 0; color: var(--ink); font-size: var(--fs-md); line-height: 1.55; overflow-wrap: anywhere; white-space: pre-wrap; }
.cn-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.cn-meta { flex: 1; min-width: 0; color: var(--subtle); font-size: var(--fs-xs); }
.cn-link { padding: 7px 10px; border-radius: 999px; border: 0; background: transparent; color: var(--muted); font: inherit; font-size: var(--fs-xs); cursor: pointer; }
.cn-link:hover { color: var(--ink); }
.cn-link:focus-visible { outline: 2px solid var(--focus); outline-offset: -1px; }
.cn-link.is-danger:hover { color: var(--danger, var(--warning)); }
.cn-row textarea, .cn-add textarea { width: 100%; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--mat-inset); color: var(--ink); font: var(--fs-sm)/1.6 var(--font-sans); resize: vertical; }
.cn-add { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 10px; padding-top: 8px; }
</style>

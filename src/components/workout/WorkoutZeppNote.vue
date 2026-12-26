<script setup lang="ts">
/**
 * 「你的感受」里的 Zepp 备注（明细 `memo` 的 summary），和把 RPE、备注写回 Zepp（#180）。
 *
 * 写回走高级通道：PUT 之后立刻从云端重取这一场，按重取回来的值说「Zepp 已收下」或「还是旧的」，
 * 不拿「请求没报错」当成功。只有云端来的运动（有 Zepp 来源、不是导入的）才能写。
 *
 * 编辑：点备注，这块框就地长高变成输入框，字留在原处，框底下露出「取消 / 写回」；收起时原路缩回。
 * 写回的进展都在标题行右边同一个位置说，不插新行；只有没写成、要解释的时候才在下面展开一行。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import { backend, toUserMessage } from '../../lib/bridge';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import { useSyncController } from '../../composables/useSyncController';
import { useZeppNoteText } from './zeppNote.i18n';

const props = defineProps<{ workoutId: string; memo: string | null; writable: boolean; rpe: number | null; watchRpe: number | null }>();
const t = useZeppNoteText();
const { markDataChanged } = useSyncController();

const editing = ref(false);
const draft = ref('');
const busy = ref(false);
const status = ref<{ kind: 'done' | 'warn' | 'bad'; text: string } | null>(null);
const frame = ref<HTMLElement | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);
/** Zepp 已经收下的那个分：不用再写一遍。 */
const taken = ref<number | null>(null);
/** Zepp 刚收下的备注：页面重读回来之前先显示它，框里不闪回旧字。 */
const written = ref<string | null>(null);
const memoNow = computed(() => (written.value ?? props.memo ?? '').trim());
let doneTimer = 0;

watch(() => props.memo, () => { written.value = null; });
watch(() => props.workoutId, () => { written.value = null; editing.value = false; status.value = null; taken.value = null; });
onBeforeUnmount(() => window.clearTimeout(doneTimer));

/** 自己打的 RPE 和手表记的不一样时才算有东西要写。 */
const rpeToWrite = computed(() => (props.rpe !== null && props.rpe !== props.watchRpe && props.rpe !== taken.value ? props.rpe : null));
const memoChanged = computed(() => editing.value && draft.value.trim() !== memoNow.value);
const canWrite = computed(() => props.writable && !busy.value && (rpeToWrite.value !== null || memoChanged.value));
/** 标题行右边此刻放什么。编辑时按钮在框里，这里空着。 */
const slot = computed(() => (busy.value ? 'busy' : status.value?.kind === 'done' ? 'done' : props.writable && rpeToWrite.value !== null && !editing.value ? 'write' : ''));

/** 改动前后的高度接起来：框平滑长高、缩回，下面的内容跟着让位。 */
const resize = async (change: () => void) => {
  const el = frame.value;
  const from = el?.offsetHeight ?? 0;
  change();
  await nextTick();
  const to = el?.offsetHeight ?? 0;
  if (!el || lessMotion() || from === to) return;
  el.style.overflow = 'clip';
  const free = () => { el.style.overflow = ''; };
  await el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: paced(340), easing: 'cubic-bezier(.3, .8, .25, 1)' }).finished.then(free, free);
};
const startEdit = () => {
  if (!props.writable || editing.value) return;
  draft.value = memoNow.value;
  status.value = null;
  void resize(() => { editing.value = true; });
  void nextTick(() => { box.value?.focus({ preventScroll: true }); box.value?.setSelectionRange(draft.value.length, draft.value.length); });
};
const close = () => { if (!busy.value && editing.value) void resize(() => { editing.value = false; }); };

async function write() {
  if (!canWrite.value) return;
  busy.value = true;
  status.value = null;
  const memo = memoChanged.value ? draft.value.trim() : null;
  const rpe = rpeToWrite.value;
  try {
    const result = await backend.writeBackWorkout(props.workoutId, rpe, memo);
    const missed = [rpe !== null && !result.rpe_confirmed, memo !== null && !result.memo_confirmed];
    if (missed[0] || missed[1]) {
      const what = missed[0] && missed[1] ? t.value.whatBoth : missed[0] ? t.value.whatRpe : t.value.whatNote;
      status.value = { kind: 'warn', text: t.value.notTaken(what) };
    } else {
      if (memo !== null) written.value = memo;
      if (rpe !== null) taken.value = rpe;
      status.value = { kind: 'done', text: t.value.done };
      window.clearTimeout(doneTimer);
      doneTimer = window.setTimeout(() => { if (status.value?.kind === 'done') status.value = null; }, 3200);
      if (editing.value) void resize(() => { editing.value = false; });
    }
    // 库里已经是重取回来的那一份：读过的缓存一起作废，页面随即重读。
    markDataChanged();
  } catch (e) {
    status.value = { kind: 'bad', text: toUserMessage(e, '') };
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="zepp-note">
    <div class="note-head">
      <span>{{ t.heading }}</span>
      <div class="state" role="status">
        <Transition name="state">
          <button v-if="slot === 'write'" key="write" type="button" class="write-pill" :title="t.writeHint(rpeToWrite)" @click="write"><Icon name="send" :size="13" />{{ t.writeBack }}</button>
          <span v-else-if="slot === 'busy'" key="busy">{{ t.writing }}</span>
          <span v-else-if="slot === 'done'" key="done" class="done"><Icon name="check" :size="14" />{{ t.done }}</span>
        </Transition>
      </div>
    </div>
    <div ref="frame" :class="['memo', { empty: !memoNow && !editing, tap: writable && !editing, editing }]">
      <textarea v-if="editing" ref="box" v-model="draft" class="memo-line" rows="3" maxlength="2000" :aria-label="t.heading" :placeholder="t.placeholder" :disabled="busy" @keydown.esc.stop.prevent="close" />
      <component :is="writable ? 'button' : 'p'" v-else :type="writable ? 'button' : undefined" class="memo-line" @click="startEdit">{{ memoNow || t.empty }}</component>
      <div v-if="editing" class="note-actions">
        <button type="button" class="pill-button" :disabled="busy" @click="close">{{ t.cancel }}</button>
        <button type="button" class="pill-button write" :disabled="!canWrite" :title="t.writeHint(rpeToWrite)" @click="write">{{ t.writeBack }}</button>
      </div>
    </div>
    <FoldTransition>
      <p v-if="status && status.kind !== 'done'" :class="['hint', status.kind]" :role="status.kind === 'bad' ? 'alert' : 'status'">{{ status.text }}</p>
    </FoldTransition>
  </div>
</template>

<style scoped>
.zepp-note { display: grid; grid-template-columns: minmax(0, 1fr); }
.note-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; margin-bottom: 8px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
/* 写回、正在写、已收下叠在同一格里换，谁都不推别的东西。 */
.state { display: grid; flex: none; align-items: center; justify-items: end; min-height: 30px; color: var(--muted); font-size: var(--fs-xs); font-weight: 600; }
.state > * { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.state .done { color: var(--accent); }
.write-pill { min-height: 30px; padding: 0 12px; border: 0; border-radius: 999px; background: var(--btn); color: var(--ink); font: inherit; cursor: pointer; transition: background .16s ease; }
.write-pill:hover { background: var(--btn-hover); }
.write-pill:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.state-enter-active { transition: opacity .2s ease .12s; }
.state-leave-active { transition: opacity .14s ease; }
.state-enter-from, .state-leave-to { opacity: 0; }

.memo { border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); transition: background .18s ease, box-shadow .2s ease; }
.memo.tap:hover { background: color-mix(in srgb, var(--ink) 5%, var(--mat-inset)); }
.memo.editing { box-shadow: var(--mat-inset-shadow), 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent); }
/* 看和改用同一套字号、行高、内边距：切换时字一动不动。 */
.memo-line { display: block; box-sizing: border-box; width: 100%; min-height: 44px; margin: 0; padding: 11px 14px; border: 0; outline: none; border-radius: inherit; background: transparent; color: var(--ink); font: inherit; font-size: var(--fs-sm); line-height: 1.55; text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; resize: none; field-sizing: content; }
textarea.memo-line { min-height: 88px; max-height: 260px; }
.memo.tap .memo-line { cursor: text; }
.memo.tap .memo-line:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.memo.empty .memo-line, .memo-line::placeholder { color: var(--subtle); }
.note-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding: 2px 8px 8px; animation: actions-in .24s ease .1s backwards; }
@keyframes actions-in { from { opacity: 0; } }
.note-actions .pill-button { min-height: 32px; padding: 0 16px; }
.pill-button.write { background: var(--accent); color: var(--accent-ink); }
.pill-button:disabled { opacity: .45; cursor: not-allowed; filter: none; scale: 1; }
.hint { margin: 0; padding-top: 8px; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.45; }
.hint.warn { color: var(--warning, var(--muted)); }
.hint.bad { color: var(--danger, var(--heart)); }
@media (prefers-reduced-motion: reduce) { .note-actions { animation: none; } .memo, .state-enter-active, .state-leave-active { transition: none; } }
</style>

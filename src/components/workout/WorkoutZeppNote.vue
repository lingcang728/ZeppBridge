<script setup lang="ts">
/**
 * 「你的感受」里的 Zepp 备注（明细 `memo` 的 summary），和把 RPE、备注写回 Zepp（#180）。
 *
 * 写回走高级通道：PUT 之后立刻从云端重取这一场，按重取回来的值说「Zepp 已收下」或「还是旧的」，
 * 不拿「请求没报错」当成功。只有云端来的运动（有 Zepp 来源、不是导入的）才能写。
 *
 * 编辑：点备注本身（没有单独的「编辑」按钮），它从原处展开成一个输入框——和「标记酸痛部位」同一种
 * 从哪来回哪去的窗口形变（ModalDialog 的 origin），同一种玻璃底和主题色，不套信纸；写好了就地写回 Zepp，
 * 关掉时缩回那段备注。
 */
import { computed, nextTick, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import ModalDialog from '../ModalDialog.vue';
import { backend, toUserMessage } from '../../lib/bridge';
import { whenDialogLanded } from '../../lib/motion/dialogFlight';
import { useZeppNoteText } from './zeppNote.i18n';

const props = defineProps<{ workoutId: string; memo: string | null; writable: boolean; rpe: number | null; watchRpe: number | null }>();
const emit = defineEmits<{ written: [] }>();
const t = useZeppNoteText();

const editing = ref(false);
const origin = ref<HTMLElement | null>(null);
const draft = ref('');
const busy = ref(false);
const status = ref<{ kind: 'done' | 'warn' | 'bad'; text: string } | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);

watch(() => props.workoutId, () => { editing.value = false; status.value = null; });

/** 自己打的 RPE 和手表记的不一样时才算有东西要写。 */
const rpeToWrite = computed(() => (props.rpe !== null && props.rpe !== props.watchRpe ? props.rpe : null));
const memoChanged = computed(() => editing.value && draft.value.trim() !== (props.memo ?? '').trim());
const canWrite = computed(() => props.writable && !busy.value && (rpeToWrite.value !== null || memoChanged.value));

async function startEdit(event: MouseEvent) {
  origin.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  draft.value = props.memo ?? '';
  editing.value = true;
  status.value = null;
  await nextTick();
  // 纸长开了再把光标放进去：形变途中聚焦会让浏览器把半截的面板滚来滚去。
  await whenDialogLanded(box.value?.closest<HTMLElement>('[data-modal-dialog]') ?? null);
  if (editing.value) box.value?.focus({ preventScroll: true });
}
const close = () => { if (!busy.value) editing.value = false; };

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
      status.value = { kind: 'done', text: t.value.done };
      editing.value = false;
    }
    emit('written');
  } catch (e) {
    status.value = { kind: 'bad', text: toUserMessage(e, '') };
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="block zepp-note">
    <div class="block-head"><span>{{ t.heading }}</span></div>
    <!-- 备注本身就是入口：点它展开成输入框。右边一枚小笔提示能改。 -->
    <component :is="writable ? 'button' : 'p'" :type="writable ? 'button' : undefined" :class="['memo', { empty: !memo, tap: writable }]"
      :title="writable ? t.edit : undefined" :aria-haspopup="writable ? 'dialog' : undefined" @click="writable && startEdit($event)">
      <span class="memo-text">{{ memo || t.empty }}</span>
      <Icon v-if="writable" name="edit" :size="14" class="memo-pen" />
    </component>
    <div v-if="writable && rpeToWrite !== null && !editing" class="actions">
      <button type="button" class="pill-button write" :disabled="!canWrite" :title="t.writeHint(rpeToWrite)" @click="write"><Icon name="send" :size="14" />{{ busy ? t.writing : t.writeBack }}</button>
    </div>
    <p v-if="status && !editing" :class="['hint', status.kind]" :role="status.kind === 'bad' ? 'alert' : 'status'">{{ status.text }}</p>

    <!-- 面板本身就是输入框（field）：和备注同一种凹槽底、同一个圆角，字在同一个位置，看起来是那段备注原地被拉大。 -->
    <ModalDialog v-if="editing" field :max-width="560" labelledby="zepp-note-title" :origin="origin" @close="close">
      <div class="note-pop">
        <h2 id="zepp-note-title" class="sr-only">{{ t.heading }}</h2>
        <textarea ref="box" v-model="draft" class="note-box" rows="6" maxlength="2000" :placeholder="t.placeholder" :disabled="busy" />
        <p v-if="status" :class="['hint', status.kind]" :role="status.kind === 'bad' ? 'alert' : 'status'">{{ status.text }}</p>
        <div class="note-actions">
          <button type="button" class="button secondary" :disabled="busy" @click="close">{{ t.cancel }}</button>
          <button type="button" class="pill-button write" :disabled="!canWrite" :title="t.writeHint(rpeToWrite)" @click="write"><Icon name="send" :size="14" />{{ busy ? t.writing : t.writeBack }}</button>
        </div>
      </div>
    </ModalDialog>
  </div>
</template>

<style scoped>
.zepp-note { display: grid; gap: 10px; }
.block-head { display: flex; align-items: center; gap: 10px; min-height: 32px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
/* 圆角取中号：展开后的面板是大号圆角，形变整段用面板的圆角（lib/motion/dialogFlight.ts 的 cornerFor），两头差得少，落地不见「变圆」。 */
.memo { display: flex; align-items: flex-start; gap: 10px; width: 100%; margin: 0; padding: 10px 12px; border: 0; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow);
  color: var(--ink); font: inherit; font-size: var(--fs-sm); line-height: 1.55; text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; }
.memo-text { flex: 1 1 auto; min-width: 0; }
.memo-pen { flex: none; margin-top: 3px; color: var(--subtle); transition: color .18s ease; }
.memo.tap:hover .memo-pen { color: var(--ink); }
.memo.empty { color: var(--subtle); }
.memo.tap { cursor: text; transition: background .18s ease; }
.memo.tap:hover { background: color-mix(in srgb, var(--ink) 5%, var(--mat-inset)); }
.memo.tap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.pill-button.write { background: var(--accent); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .25), 0 4px 14px -6px var(--accent); color: var(--accent-ink); }
.pill-button.write > svg:first-child { color: currentColor; }
.pill-button:disabled { opacity: .45; cursor: not-allowed; filter: none; scale: 1; }
.hint { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.45; }
.hint.done { color: var(--accent); }
.hint.warn { color: var(--warning, var(--muted)); }
.hint.bad { color: var(--danger, var(--heart)); }

/* 展开后的输入框：面板自己就是那块凹槽（ModalDialog 的 field），输入区透明、内边距和字号行高与备注一致，
   字落在和备注同一个位置；底下一排按钮。 */
.note-pop { display: grid; }
.note-box { display: block; width: 100%; min-height: 160px; box-sizing: border-box; margin: 0; padding: 10px 12px; border: 0; outline: none;
  background: transparent; color: var(--ink); font: inherit; font-size: var(--fs-sm); line-height: 1.55; resize: none; }
.note-box::placeholder { color: var(--subtle); }
.note-pop .hint { padding: 0 12px 4px; }
.note-actions { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 4px 10px 10px; }
</style>

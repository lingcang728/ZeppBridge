<script setup lang="ts">
/**
 * 「你的感受」里的 Zepp 备注（明细 `memo` 的 summary），和把 RPE、备注写回 Zepp（#180）。
 *
 * 写回走高级通道：PUT 之后立刻从云端重取这一场，按重取回来的值说「Zepp 已收下」或「还是旧的」，
 * 不拿「请求没报错」当成功。只有云端来的运动（有 Zepp 来源、不是导入的）才能写。
 */
import { computed, nextTick, ref, watch } from 'vue';
import { backend, toUserMessage } from '../../lib/bridge';
import { useZeppNoteText } from './zeppNote.i18n';

const props = defineProps<{ workoutId: string; memo: string | null; writable: boolean; rpe: number | null; watchRpe: number | null }>();
const emit = defineEmits<{ written: [] }>();
const t = useZeppNoteText();

const editing = ref(false);
const draft = ref('');
const busy = ref(false);
const status = ref<{ kind: 'done' | 'warn' | 'bad'; text: string } | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);

watch(() => props.workoutId, () => { editing.value = false; status.value = null; });

/** 自己打的 RPE 和手表记的不一样时才算有东西要写。 */
const rpeToWrite = computed(() => (props.rpe !== null && props.rpe !== props.watchRpe ? props.rpe : null));
const memoChanged = computed(() => editing.value && draft.value.trim() !== (props.memo ?? '').trim());
const canWrite = computed(() => props.writable && !busy.value && (rpeToWrite.value !== null || memoChanged.value));

async function startEdit() {
  draft.value = props.memo ?? '';
  editing.value = true;
  status.value = null;
  await nextTick();
  box.value?.focus();
}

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
    <div class="block-head"><span>{{ t.heading }}</span>
      <button v-if="writable && !editing" type="button" class="link" @click="startEdit">{{ t.edit }}</button>
      <button v-else-if="editing" type="button" class="link" :disabled="busy" @click="editing = false">{{ t.cancel }}</button></div>
    <textarea v-if="editing" ref="box" v-model="draft" class="note-box" rows="3" maxlength="2000" :placeholder="t.placeholder" :disabled="busy" />
    <p v-else-if="memo" class="memo">{{ memo }}</p>
    <p v-else class="memo empty">{{ t.empty }}</p>
    <template v-if="writable && (editing || rpeToWrite !== null)">
      <p class="hint">{{ t.writeHint(rpeToWrite) }}</p>
      <div class="actions"><button type="button" class="button secondary" :disabled="!canWrite" @click="write">{{ busy ? t.writing : t.writeBack }}</button></div>
    </template>
    <p v-if="status" :class="['hint', status.kind]" :role="status.kind === 'bad' ? 'alert' : 'status'">{{ status.text }}</p>
  </div>
</template>

<style scoped>
.zepp-note { display: grid; gap: 8px; }
.block-head { display: flex; align-items: baseline; gap: 10px; color: var(--muted); font-size: var(--fs-sm); }
.link { margin-left: auto; padding: 0; border: 0; background: transparent; color: var(--muted); font: inherit; font-size: var(--fs-xs); cursor: pointer; }
.link:hover { color: var(--ink); }
.memo { margin: 0; color: var(--ink); font-size: var(--fs-sm); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.memo.empty { color: var(--subtle); }
.note-box { width: 100%; min-height: 72px; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--radius-sm, 10px); background: var(--cap-track);
  color: var(--ink); font: inherit; font-size: var(--fs-sm); line-height: 1.5; resize: vertical; box-sizing: border-box; }
.note-box:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.hint { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.45; }
.hint.done { color: var(--accent); }
.hint.warn { color: var(--warning, var(--muted)); }
.hint.bad { color: var(--danger, var(--heart)); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>

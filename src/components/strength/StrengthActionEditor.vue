<script setup lang="ts">
/* 一个动作的本地名、归并和主肌群修正。只存在本机的修正表里，Zepp 的原始动作编号一个字不改：清空就回到原样。 */
import { computed, ref } from 'vue';
import ModalDialog from '../ModalDialog.vue';
import CapsuleWheel from '../CapsuleWheel.vue';
import { useStrengthText } from './strength.i18n';
import { useMessages } from '../../i18n';
import { useStrengthCatalog } from '../../composables/useStrengthCatalog';
import { backend, toUserMessage } from '../../lib/bridge';
import { resolveStrengthExerciseLabel, strengthCatalogMessages } from '../../lib/strengthCatalog.i18n';
import { exerciseLabel } from '../../lib/strength/label';
import type { StrengthActionLocal, StrengthExerciseProgress } from '../../types';

const props = defineProps<{
  exercise: StrengthExerciseProgress;
  exercises: StrengthExerciseProgress[];
  locals: StrengthActionLocal[];
}>();
const emit = defineEmits<{ close: []; saved: [] }>();

const MUSCLES = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core', 'glutes', 'legs'] as const;

const t = useStrengthText();
const catalog = useMessages(strengthCatalogMessages);
const zepp = useStrengthCatalog(computed(() => true));
const zeppLabel = (code: number, key: string | null, name: string | null) =>
  resolveStrengthExerciseLabel(key, code, catalog.value, zepp.value.get(code)?.name, name);

const saved = props.locals.find((one) => one.actionCode === props.exercise.actionCode);
const alias = ref(saved?.alias ?? '');
const mergeInto = ref(0);
const muscle = ref(saved?.muscleGroup ?? '');
const busy = ref(false);
const error = ref('');

const original = computed(() => zeppLabel(props.exercise.actionCode, props.exercise.exerciseKey, props.exercise.exerciseName));
/** 已经并进来的动作：一个个能拆开。有它们在，这个动作自己就不能再并走（归并只走一层）。 */
const merged = computed(() => props.locals.filter((one) => one.mergeInto === props.exercise.actionCode));
const mergeItems = computed(() => [
  { value: 0, label: t.value.mergeNone },
  ...props.exercises.filter((one) => one.actionCode !== props.exercise.actionCode)
    .map((one) => ({ value: one.actionCode, label: exerciseLabel(one, catalog.value, zepp.value.get(one.actionCode)?.name) })),
]);
const muscleItems = computed(() => [
  { value: '', label: t.value.muscleZepp },
  ...MUSCLES.map((group) => ({ value: group as string, label: catalog.value.muscles[group] })),
]);

const store = async (input: StrengthActionLocal) => {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await backend.strengthActionSave(input);
    emit('saved');
  } catch (cause) {
    error.value = toUserMessage(cause, t.value.saveFailed);
  } finally {
    busy.value = false;
  }
};
const save = () => store({
  actionCode: props.exercise.actionCode, alias: alias.value.trim() || null, mergeInto: mergeInto.value || null, muscleGroup: muscle.value || null,
});
const reset = () => store({ actionCode: props.exercise.actionCode, alias: null, mergeInto: null, muscleGroup: null });
const unmerge = (local: StrengthActionLocal) => store({ ...local, mergeInto: null });
const close = () => { if (!busy.value) emit('close'); };
</script>

<template>
  <ModalDialog labelledby="strength-action-title" :max-width="480" @close="close">
    <form novalidate class="action-form" @submit.prevent="save">
      <h2 id="strength-action-title">{{ t.editTitle }}</h2>
      <p class="hint">{{ t.zeppName(original, `#${exercise.actionCode}`) }}</p>
      <fieldset :disabled="busy">
        <label>{{ t.alias }}<input v-model="alias" maxlength="60" :placeholder="original" data-strength-alias /></label>
        <div v-if="!merged.length && mergeItems.length > 1" class="field">
          <span>{{ t.merge }}</span>
          <CapsuleWheel v-model="mergeInto" :span="280" :items="mergeItems" :aria-label="t.merge" plain />
        </div>
        <div class="field">
          <span>{{ t.muscle }}</span>
          <CapsuleWheel v-model="muscle" :span="280" :items="muscleItems" :aria-label="t.muscle" plain />
        </div>
        <div v-if="merged.length" class="field">
          <span>{{ t.merged }}</span>
          <ul class="merged">
            <li v-for="one in merged" :key="one.actionCode">
              <span>{{ one.alias ?? zeppLabel(one.actionCode, null, null) }} <small>#{{ one.actionCode }}</small></span>
              <button type="button" class="button button-secondary" @click="unmerge(one)">{{ t.unmerge }}</button>
            </li>
          </ul>
        </div>
      </fieldset>
      <p class="hint">{{ t.local }}</p>
      <p v-if="error" class="save-error" role="alert">{{ error }}</p>
      <footer>
        <button v-if="saved" type="button" class="button button-secondary reset" :disabled="busy" @click="reset">{{ t.reset }}</button>
        <button type="button" class="button button-secondary" :disabled="busy" @click="close">{{ t.cancel }}</button>
        <button type="submit" class="button button-primary" :disabled="busy">{{ t.save }}</button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.action-form { display: grid; gap: 12px; }
.action-form h2, .action-form p { margin: 0; }
.action-form h2 { font-size: var(--fs-xl); }
fieldset { display: grid; gap: 14px; min-width: 0; margin: 0; padding: 0; border: 0; }
label, .field { display: grid; gap: 6px; min-width: 0; color: var(--muted); font-size: var(--fs-sm); }
.field :deep(.wheel) { justify-self: start; }
input { box-sizing: border-box; width: 100%; min-width: 0; padding: 10px 14px; border: 0; border-radius: 14px; outline: none; background: var(--cap-track); box-shadow: var(--cap-track-shadow); color: var(--ink); font: inherit; }
input:focus { box-shadow: var(--cap-track-shadow), 0 0 0 2px var(--focus); }
.hint { color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; overflow-wrap: anywhere; }
.merged { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.merged li { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--ink); }
.merged small { color: var(--subtle); }
.save-error { color: var(--heart); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px 10px; }
.reset { margin-right: auto; }
</style>

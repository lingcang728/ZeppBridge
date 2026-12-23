<script setup lang="ts">
/* 重新计算：先不先同步、看多久、计入哪几面、出生年月和性别。只存在本机。 */
import { computed, reactive, ref } from 'vue';
import type { AgeFactor, BodyAgeSettings, BodyAgeSex } from '../../types/bodyAge';
import { intlLocale } from '../../i18n';
import GlassSwitch from '../GlassSwitch.vue';
import ModalDialog from '../ModalDialog.vue';
import SegmentTrack from '../SegmentTrack.vue';
import WheelColumn from '../WheelColumn.vue';
import FactorIcon from './FactorIcon.vue';
import { FACTORS } from './factors';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ settings: BodyAgeSettings; birthYearHint: number | null; canSync: boolean; origin?: HTMLElement | null }>();
const emit = defineEmits<{ close: []; save: [settings: BodyAgeSettings, syncFirst: boolean] }>();
const t = useBodyAgeText();
const now = new Date();
const [year, month] = (props.settings.birthMonth ?? '').split('-').map(Number);
const draft = reactive({
  year: year || props.birthYearHint || now.getFullYear() - 35,
  month: month || 6,
  sex: props.settings.sex as BodyAgeSex | null,
  windowDays: props.settings.windowDays,
  excluded: [...props.settings.excluded],
});
const syncFirst = ref(props.canSync && !!props.settings.birthMonth);
const asked = ref(false);

const years = Array.from({ length: 100 }, (_, index) => now.getFullYear() - 99 + index).map((value) => ({ value, label: String(value) }));
const months = computed(() => {
  const format = new Intl.DateTimeFormat(intlLocale(), { month: 'long' });
  return Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: format.format(new Date(2026, index, 1)) }));
});
const windows = computed(() => [30, 90, 180].map((value) => ({ value, label: t.value.form.days(value) })));
const sexes = computed(() => (['male', 'female', 'unspecified'] as const).map((value) => ({ value, label: t.value.form[value] })));
const toggle = (factor: AgeFactor) => {
  draft.excluded = draft.excluded.includes(factor) ? draft.excluded.filter((one) => one !== factor) : [...draft.excluded, factor];
};
const save = () => {
  asked.value = true;
  if (!draft.sex) return;
  emit('save', {
    ...props.settings, birthMonth: `${draft.year}-${String(draft.month).padStart(2, '0')}`, sex: draft.sex, windowDays: draft.windowDays, excluded: draft.excluded,
  }, syncFirst.value);
};
</script>

<template>
  <ModalDialog labelledby="body-age-form" :max-width="590" :origin="origin" @close="emit('close')">
    <form class="form" novalidate @submit.prevent="save">
      <h2 id="body-age-form">{{ t.form.title }}</h2>
      <div class="profile">
        <fieldset>
          <legend>{{ t.form.profile }}</legend>
          <div class="wheels"><WheelColumn v-model="draft.year" :items="years" :label="t.form.year" /><WheelColumn v-model="draft.month" :items="months" :label="t.form.month" /></div>
        </fieldset>
        <div class="stack">
          <fieldset>
            <legend>{{ t.form.sex }}</legend>
            <SegmentTrack :model-value="draft.sex ?? 'unset'" :items="sexes" compact :aria-label="t.form.sex" @update:model-value="draft.sex = $event as BodyAgeSex" />
            <!-- 两句叠在同一格里换：弹窗的高度不跟着变。 -->
            <div class="notes"><p class="hint" :class="{ off: asked && !draft.sex }">{{ t.form.sexHint }}</p><p class="field-error" :class="{ off: !asked || draft.sex }" :role="asked && !draft.sex ? 'alert' : undefined">{{ t.form.needSex }}</p></div>
          </fieldset>
          <fieldset>
            <legend>{{ t.form.window }}</legend>
            <SegmentTrack v-model="draft.windowDays" :items="windows" compact :aria-label="t.form.window" />
          </fieldset>
        </div>
      </div>
      <fieldset>
        <legend>{{ t.form.include }}</legend>
        <div class="faces">
          <button v-for="factor in FACTORS" :key="factor" type="button" class="face" :aria-pressed="!draft.excluded.includes(factor)" @click="toggle(factor)">
            <FactorIcon :factor="factor" :size="16" />{{ t.factors[factor] }}
          </button>
        </div>
      </fieldset>
      <label v-if="canSync" class="row"><span>{{ t.form.syncFirst }}</span><GlassSwitch v-model="syncFirst" :aria-label="t.form.syncFirst" /></label>
      <footer>
        <button type="button" class="button button-secondary" @click="emit('close')">{{ t.form.cancel }}</button>
        <button type="submit" class="button button-primary">{{ t.form.save }}</button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.form { display: grid; gap: var(--space-4); }
h2 { margin: 0; font-size: var(--fs-xl); font-weight: 600; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0 0 7px; color: var(--muted); font-size: var(--fs-sm); }
.profile { display: grid; grid-template-columns: minmax(0, 190px) minmax(0, 1fr); gap: var(--space-4) var(--space-6); }
.stack { display: grid; align-content: start; gap: var(--space-4); }
.wheels { display: grid; grid-template-columns: 1fr 1.25fr; gap: 6px; }
.notes { display: grid; margin-top: 7px; }
.hint, .field-error { grid-area: 1 / 1; margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.5; transition: opacity 180ms ease, visibility 0s; }
.notes .off { visibility: hidden; opacity: 0; transition: opacity 180ms ease, visibility 0s 180ms; }
.field-error { color: var(--heart); }
.faces { display: flex; flex-wrap: wrap; gap: 8px; }
.face { display: inline-flex; align-items: center; gap: 7px; padding: 7px 13px; border: 0; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--subtle); font: inherit; font-size: var(--fs-sm); text-decoration: line-through; cursor: pointer; }
.face[aria-pressed='true'] { background: color-mix(in srgb, var(--accent) 16%, var(--mat-inset)); color: var(--ink); text-decoration: none; }
.face[aria-pressed='true'] > svg { color: var(--accent); }
.face:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); font-size: var(--fs-md); }
footer { display: flex; justify-content: flex-end; gap: 10px; }
@media (max-width: 560px) { .profile { grid-template-columns: 1fr; } }
</style>

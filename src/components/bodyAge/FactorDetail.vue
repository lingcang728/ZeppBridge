<script setup lang="ts">
/* 点开的那一项（弹窗）：拖着看多一点、少一点会怎样（FactorTry）；没有计入的说清楚还缺什么。 */
import { computed } from 'vue';
import type { AgeFactorReport, BodyAgeReport, BodyAgeSettings } from '../../types/bodyAge';
import { formatDate } from '../../lib/format';
import FactorTry from './FactorTry.vue';
import ObjectArt from '../art/ObjectArt.vue';
import ModalDialog from '../ModalDialog.vue';
import { FACTOR_ART, factorTone } from './factors';
import { partValue } from './partValue';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{
  one: AgeFactorReport; report: BodyAgeReport;
  /** 用户自己存的设置：用来分清是在这里排除的，还是在「参与分析」里关掉的。 */
  settings: BodyAgeSettings;
  /** 这一面显示几岁（和六个格子同一个数）。 */
  years: number | null;
  origin: HTMLElement;
}>();
const emit = defineEmits<{ close: [] }>();
const t = useBodyAgeText();

const missing = computed(() => {
  const { one } = props;
  switch (one.status) {
    case 'too_few_days': return t.value.tooFew(one.daysUsed, one.daysNeeded);
    case 'no_data': return t.value.noData(one.factor === 'vo2max' ? 180 : props.report.windowDays);
    case 'stale': return one.lastDate ? t.value.stale(formatDate(one.lastDate, 'dated')) : t.value.noData(180);
    case 'excluded': return props.settings.excluded.includes(one.factor) ? t.value.excludedHere : t.value.excludedAnalysis;
    default: return null;
  }
});
</script>

<template>
  <ModalDialog labelledby="age-factor-title" :max-width="640" :origin="origin" @close="emit('close')">
    <article class="factor-detail" :style="{ '--tone': factorTone(one.factor) }">
      <h2 id="age-factor-title"><ObjectArt :name="FACTOR_ART[one.factor]" :size="44" />{{ t.factors[one.factor] }}</h2>
      <dl v-if="missing ? one.status !== 'no_data' : one.parts.length > 1" class="readings">
        <div v-for="part in missing ? one.parts : one.parts.slice(1)" :key="part.part">
          <dt>{{ t.parts[part.part] }}</dt><dd><strong>{{ partValue(part.part, part.value) }}</strong></dd>
        </div>
      </dl>
      <p v-if="missing" class="lead">{{ missing }}</p>
      <FactorTry v-else :report="one" :years="years" />
    </article>
  </ModalDialog>
</template>

<style scoped>
.factor-detail { display: grid; gap: var(--space-4); color: var(--ink); }
h2, p, dl, dd { margin: 0; }
h2 { display: flex; align-items: center; gap: 12px; font-size: var(--fs-xl); font-weight: 700; }
.readings { display: flex; flex-wrap: wrap; gap: 14px 40px; }
dt { color: var(--muted); font-size: var(--fs-xs); }
dd { font-variant-numeric: tabular-nums; }
strong { font-family: var(--font-num); font-size: var(--fs-2xl); font-weight: 650; line-height: 1.35; }
.lead { font-size: var(--fs-md); line-height: 1.55; text-wrap: pretty; }
</style>

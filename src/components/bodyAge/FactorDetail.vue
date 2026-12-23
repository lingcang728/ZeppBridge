<script setup lang="ts">
/* 点开的那一项（弹窗）：让年龄变大还是变小、你和同龄人各是多少、用了多久的数据；没有计入的说清楚还缺什么。 */
import { computed } from 'vue';
import type { AgeFactorReport, BodyAgeReport, BodyAgeSettings } from '../../types/bodyAge';
import { formatDate, formatMetric, formatNumber } from '../../lib/format';
import FactorCurve from './FactorCurve.vue';
import { signedYears, splitUnit } from './ageNumbers';
import ModalDialog from '../ModalDialog.vue';
import { factorTone } from './factors';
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

const unit = computed(() => splitUnit(t.value.years));
const share = computed(() => formatNumber(props.one.coverage, { style: 'percent' }));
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
const sources = computed(() => {
  const { one } = props;
  if (one.status !== 'counted') return [];
  if (one.factor === 'vo2max') {
    return [one.lastDate && t.value.lastReading(formatDate(one.lastDate, 'auto')), one.coverage < 0.995 && t.value.aging(share.value)].filter(Boolean);
  }
  return [t.value.usedDays(one.daysUsed), one.coverage < 0.995 && t.value.partial(share.value)].filter(Boolean);
});
const regularity = computed(() => (props.one.factor === 'sleep' && props.report.sleepRegularity
  ? t.value.regularity(formatMetric(props.report.sleepRegularity.sri)) : null));
</script>

<template>
  <ModalDialog labelledby="age-factor-title" :max-width="640" :origin="origin" @close="emit('close')">
    <article class="factor-detail" :style="{ '--tone': factorTone(one.factor) }">
      <h2 id="age-factor-title"><i aria-hidden="true" />{{ t.factors[one.factor] }}</h2>
      <dl class="readings">
        <div v-if="years !== null"><dt>{{ t.title }}</dt><dd><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ signedYears(years) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></dd></div>
        <template v-if="one.status !== 'no_data'">
          <div v-for="part in one.parts" :key="part.part">
            <dt>{{ t.parts[part.part] }}</dt><dd><strong>{{ partValue(part.part, part.value) }}</strong></dd>
            <dd v-if="part.typical !== null" class="peers">{{ t.peers }} {{ partValue(part.part, part.typical) }}</dd>
          </div>
        </template>
      </dl>
      <p v-if="missing" class="lead">{{ missing }}</p>
      <template v-else>
        <FactorCurve :report="one" detailed />
        <p class="lead">{{ t.why[one.factor] }}</p>
        <ul class="sources"><li v-for="line in sources" :key="String(line)">{{ line }}</li><li v-if="regularity">{{ regularity }}</li></ul>
      </template>
    </article>
  </ModalDialog>
</template>

<style scoped>
.factor-detail { display: grid; gap: var(--space-4); color: var(--ink); }
h2, p, dl, dd, ul { margin: 0; padding: 0; }
h2 { display: flex; align-items: center; gap: 8px; font-size: var(--fs-xl); font-weight: 700; }
h2 i { width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }
.readings { display: flex; flex-wrap: wrap; gap: 14px 40px; }
dt, .peers, small { color: var(--muted); font-size: var(--fs-xs); }
dd { font-variant-numeric: tabular-nums; }
strong { font-family: var(--font-num); font-size: var(--fs-3xl); font-weight: 650; line-height: 1.35; }
.readings small { margin: 0 4px; }
.lead { font-size: var(--fs-md); line-height: 1.55; text-wrap: pretty; }
.sources { display: grid; gap: 3px; color: var(--muted); font-size: var(--fs-xs); line-height: 1.5; list-style: none; }
</style>

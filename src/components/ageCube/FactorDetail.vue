<script setup lang="ts">
/* 点开的那一面：让年龄变大还是变小、你和同龄人各是多少、用了多久的数据；没有计入的说清楚还缺什么。 */
import { computed } from 'vue';
import type { AgeFactorReport, BodyAgeReport, BodyAgeSettings } from '../../types/bodyAge';
import { ageFaceColor } from '../../lib/metricTone';
import { formatDate, formatMetric, formatNumber } from '../../lib/format';
import FactorCurve from './FactorCurve.vue';
import FactorIcon from './FactorIcon.vue';
import { signedYears } from './ageNumbers';
import { partValue } from './partValue';
import { useAgeCubeText } from './ageCube.i18n';

const props = defineProps<{
  one: AgeFactorReport; report: BodyAgeReport;
  /** 用户自己存的设置：用来分清是在这里排除的，还是在「参与分析」里关掉的。 */
  settings: BodyAgeSettings;
  /** 这一面显示几岁（和六个格子同一个数）。 */
  years: number | null;
  busy: boolean;
}>();
const emit = defineEmits<{ strength: [always: boolean] }>();
const t = useAgeCubeText();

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
  <article class="factor-detail surface-card" :style="{ '--tone': ageFaceColor(one.factor) }" aria-live="polite">
    <!-- 睡眠那张画一轮月亮和几层山丘，其余只留自己的颜色。 -->
    <svg v-if="one.factor === 'sleep'" class="hills" viewBox="0 0 520 112" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <path class="moon" d="M448 18a22 22 0 1 0 20 35 18 18 0 0 1-20-35Z" />
      <path class="far" d="M90 112C180 80 240 62 300 72s120 24 220-6v46Z" /><path class="near" d="M170 112c80-24 130-10 190-24s100-14 160-4v28Z" />
    </svg>
    <!-- 最大摄氧量的图标是「Vo」两个字，放大了像没写完的标题，不垫。 -->
    <span v-else-if="one.factor !== 'vo2max'" class="ghost"><FactorIcon :factor="one.factor" :size="132" /></span>
    <header>
      <h2><FactorIcon :factor="one.factor" :size="20" />{{ t.factors[one.factor] }}</h2>
      <p :class="['years', 'tabular-nums', { 'is-none': years === null }]">{{ years === null ? t.statusShort[one.status] : t.years(signedYears(years)) }}</p>
    </header>

    <template v-if="one.status === 'unconfirmed'">
      <p class="lead">{{ t.strengthAsk }}</p>
      <div class="answers">
        <button type="button" class="button button-primary" :disabled="busy" @click="emit('strength', true)">{{ t.strengthYes }}</button>
        <button v-if="settings.strengthConfirmed === null" type="button" class="button button-secondary" :disabled="busy" @click="emit('strength', false)">{{ t.strengthNo }}</button>
      </div>
      <p class="note">{{ t.strengthWhy }}</p>
    </template>
    <p v-else-if="missing" class="lead">{{ missing }}</p>

    <table v-if="one.parts.length && one.status !== 'no_data'" class="readings">
      <thead><tr><td /><th scope="col">{{ t.you }}</th><th v-if="one.parts.some((part) => part.typical !== null)" scope="col">{{ t.peers }}</th></tr></thead>
      <tbody class="tabular-nums">
        <tr v-for="part in one.parts" :key="part.part">
          <th scope="row">{{ t.parts[part.part] }}</th><td>{{ partValue(part.part, part.value) }}</td><td v-if="part.typical !== null" class="peers">{{ partValue(part.part, part.typical) }}</td>
        </tr>
      </tbody>
    </table>
    <template v-if="one.status === 'counted'">
      <FactorCurve :report="one" />
      <p class="why">{{ t.why[one.factor] }}</p>
      <ul class="sources"><li v-for="line in sources" :key="String(line)">{{ line }}</li><li v-if="regularity">{{ regularity }}</li></ul>
    </template>
  </article>
</template>

<style scoped>
.factor-detail { position: relative; display: grid; align-content: start; gap: var(--space-3); padding: 22px 24px 20px; background: linear-gradient(200deg, color-mix(in srgb, var(--tone) 24%, transparent), transparent 58%), var(--mat-card); }
.factor-detail > :not(.hills, .ghost) { position: relative; }
/* 只占标题那一截，往下淡出：不压到下面的读数。 */
.hills { position: absolute; top: 0; right: 0; width: min(62%, 520px); height: 112px; -webkit-mask-image: linear-gradient(black 72%, transparent); mask-image: linear-gradient(black 72%, transparent); }
.moon { fill: color-mix(in srgb, var(--altitude) 78%, white); }
.far { fill: color-mix(in srgb, var(--tone) 34%, transparent); }
.near { fill: color-mix(in srgb, var(--tone) 24%, var(--surface)); }
.ghost { position: absolute; top: -14px; right: -10px; color: var(--tone); opacity: .13; }
h2, p { margin: 0; }
h2 { display: flex; align-items: center; gap: 9px; font-size: var(--fs-lg); font-weight: 600; }
h2 > svg { flex: none; color: var(--tone); }
.years { margin-top: 6px; font-size: 40px; font-weight: 700; line-height: 1.15; letter-spacing: -.01em; }
.years.is-none { color: var(--muted); font-size: var(--fs-3xl); font-weight: 600; }
.lead { font-size: var(--fs-md); line-height: 1.6; }
.answers { display: flex; flex-wrap: wrap; gap: 10px; }
.note, .why { color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }
.readings { width: 100%; border-collapse: collapse; font-size: var(--fs-md); }
.readings th { font-weight: 400; text-align: left; color: var(--muted); }
.readings thead th { font-size: var(--fs-2xs); color: var(--subtle); }
.readings td, .readings th { padding: 3px 14px 3px 0; vertical-align: baseline; }
.readings tbody td { font-weight: 600; }
.readings tbody .peers { color: var(--muted); font-weight: 400; }
.sources { display: grid; gap: 3px; margin: 0; padding: 0; color: var(--subtle); font-size: var(--fs-xs); list-style: none; }
</style>

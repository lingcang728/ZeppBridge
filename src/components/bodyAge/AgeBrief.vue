<script setup lang="ts">
/* 概览「身体年龄」卡的内容：一根尺，右端是实际年龄，往左走到估算年龄；中间走过的这几年按来处分段，
   每一段的长短就是它占的岁数，加起来正好是两个年龄的差。让年龄变大的那几项排在右边，画成斜纹，数字前是加号。
   还没揭晓的第一份结果、算不出来时，大数是「–」，旁边写该做什么。 */
import { computed } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import ObjectArt from '../art/ObjectArt.vue';
import { assembleOrder } from './assemble';
import { FACTOR_ART, factorTone } from './factors';
import { ageText, plainYears, shownAges, shownYears, splitUnit } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: BodyAgeReport | null; /** 有没有可以给人看的结果。 */ open: boolean }>();
const t = useBodyAgeText();
const ages = computed(() => (props.open ? shownAges(props.report) : null));
const unit = computed(() => splitUnit(t.value.ageValue));
/** 「实际 35.4 岁」：数字大一点，前后的字照各语言的写法。 */
const actual = computed(() => splitUnit(t.value.actualAge));
/** 影响大的在前；没有影响的（0 岁）没有段。 */
const parts = computed(() => {
  if (!ages.value) return [];
  const years = shownYears(props.report);
  const rows = assembleOrder(years).map((factor) => ({ factor, years: years.get(factor)! })).filter((row) => row.years !== 0);
  return [...rows.filter((row) => row.years < 0), ...rows.filter((row) => row.years > 0)];
});
const say = computed(() => {
  if (ages.value) { const { difference } = ages.value; return difference < 0 ? t.value.younger(plainYears(difference)) : difference > 0 ? t.value.older(plainYears(difference)) : t.value.same; }
  return !props.report ? '' : props.report.status === 'ready' ? t.value.revealFirst : t.value.miniStatus[props.report.status];
});
</script>

<template>
  <div class="age-brief">
    <div :class="['read', { bare: !ages }]">
      <span class="value"><template v-if="ages"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ ageText(ages.estimated) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></template><strong v-else>–</strong></span>
      <template v-if="ages">
        <span v-if="ages.difference" class="gap" role="img" :aria-label="say" :title="say">{{ ages.difference < 0 ? '↓' : '↑' }} {{ plainYears(ages.difference) }}</span>
        <span class="actual">{{ actual[0] }}<b>{{ ageText(ages.actual) }}</b>{{ actual[1] }}</span>
      </template>
      <span v-else-if="say" class="say">{{ say }}</span>
    </div>
    <ul v-if="parts.length">
      <li v-for="part in parts" :key="part.factor" :title="t.factors[part.factor]" :class="{ older: part.years > 0 }" :style="{ '--part': factorTone(part.factor), flexGrow: Math.abs(part.years) }">
        <i aria-hidden="true" />
        <span class="what"><ObjectArt :name="FACTOR_ART[part.factor]" :size="46" flat /><span class="sr-only">{{ t.factors[part.factor] }}</span><b>{{ part.years > 0 ? '+' : '−' }}{{ plainYears(part.years) }}</b></span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.age-brief { container-type: inline-size; display: grid; gap: 22px; min-width: 0; }
.read { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 18px; min-width: 0; }
.read.bare { align-items: center; }
.value { display: flex; align-items: baseline; gap: 7px; }
strong { color: var(--ink); font-family: var(--font-num); font-size: 80px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.035em; line-height: .86; }
small { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; }
.gap { padding: 3px 12px; border-radius: 999px; background: color-mix(in srgb, var(--tone, var(--accent)) 18%, transparent); color: var(--ink); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.5; white-space: nowrap; }
.actual { display: inline-flex; align-items: baseline; gap: 6px; margin-inline-start: auto; color: var(--muted); font-size: var(--fs-md); font-weight: 600; }
.actual b { color: var(--ink); font-family: var(--font-num); font-size: 28px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1; }
.say { color: var(--ink); font-size: var(--fs-md); font-weight: 600; line-height: 1.4; }
ul { display: flex; gap: 4px; min-width: 0; margin: 0; padding: 0; list-style: none; }
li { display: grid; flex: 1 1 0; align-content: start; gap: 12px; min-width: 44px; }
li i { height: 28px; border-radius: 7px; background: var(--part); }
li:first-child i { border-start-start-radius: 999px; border-end-start-radius: 999px; }
li:last-child i { border-start-end-radius: 999px; border-end-end-radius: 999px; }
.older i { background: repeating-linear-gradient(135deg, var(--part) 0 5px, color-mix(in srgb, var(--part) 45%, transparent) 5px 10px); }
.what { display: grid; justify-items: start; justify-self: start; gap: 6px; min-width: 0; }
.what b { color: var(--ink); font-family: var(--font-num); font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1; }
@container (max-width: 430px) { strong { font-size: 66px; } }
</style>

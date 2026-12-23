<script setup lang="ts">
/* 概览「身体年龄」卡的内容：左边估算年龄、比实际小几岁，右边每一项让你年轻或老了几岁，和那一页写的是同一组数。
   还没揭晓的第一份结果、算不出来时，大数是「–」，旁边写该做什么。 */
import { computed } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import ObjectArt from '../art/ObjectArt.vue';
import { assembleOrder } from './assemble';
import { FACTOR_ART, factorTone } from './factors';
import { ageText, plainYears, shownAges, shownYears, signedYears, splitUnit } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: BodyAgeReport | null; /** 有没有可以给人看的结果。 */ open: boolean }>();
const t = useBodyAgeText();
const ages = computed(() => (props.open ? shownAges(props.report) : null));
const unit = computed(() => splitUnit(t.value.ageValue));
/** 影响大的在前。横条共用一把尺，最长的那条占满。 */
const rows = computed(() => {
  if (!ages.value) return [];
  const years = shownYears(props.report), reach = Math.max(0.1, ...[...years.values()].map(Math.abs));
  return assembleOrder(years).map((factor) => ({ factor, years: years.get(factor)!, width: `${Math.max(3, Math.abs(years.get(factor)!) / reach * 100)}%` }));
});
const say = computed(() => {
  if (ages.value) { const { difference } = ages.value; return difference < 0 ? t.value.younger(plainYears(difference)) : difference > 0 ? t.value.older(plainYears(difference)) : t.value.same; }
  return !props.report ? '' : props.report.status === 'ready' ? t.value.revealFirst : t.value.miniStatus[props.report.status];
});
</script>

<template>
  <div class="age-brief">
    <div class="read"><span class="value"><template v-if="ages"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ ageText(ages.estimated) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></template><strong v-else>–</strong></span><span v-if="say" class="say">{{ say }}</span></div>
    <ul v-if="rows.length">
      <li v-for="row in rows" :key="row.factor" :style="{ '--tone': factorTone(row.factor) }"><ObjectArt :name="FACTOR_ART[row.factor]" :size="24" flat /><span>{{ t.factors[row.factor] }}</span><i><b :style="{ width: row.width }" /></i><em class="tabular-nums">{{ signedYears(row.years) }}</em></li>
    </ul>
  </div>
</template>

<style scoped>
.age-brief { container-type: inline-size; display: flex; flex-wrap: wrap; align-items: center; gap: 14px 40px; min-width: 0; }
.read { display: grid; flex: 0 1 max-content; gap: 4px; max-width: 200px; }
.value { display: flex; align-items: baseline; gap: 5px; }
strong { color: var(--ink); font-family: var(--font-num); font-size: 60px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.02em; line-height: 1.1; }
small { color: var(--muted); font-size: var(--fs-sm); }
.say { color: var(--ink); font-size: var(--fs-md); font-weight: 600; line-height: 1.4; }
ul { display: grid; flex: 1 1 260px; gap: 6px; min-width: 0; margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 24px minmax(70px, 1fr) minmax(50px, 1.5fr) 38px; align-items: center; gap: 10px; min-height: 26px; color: var(--ink); font-size: var(--fs-sm); line-height: 1.25; }
li span { overflow-wrap: anywhere; }
li i { height: 8px; border-radius: 4px; background: color-mix(in srgb, var(--ink) 7%, transparent); }
li b { display: block; height: 100%; border-radius: inherit; background: var(--tone); }
li em { font-family: var(--font-num); font-style: normal; font-weight: 650; text-align: end; }
@container (max-width: 430px) { .read { max-width: none; grid-template-columns: auto 1fr; align-items: baseline; gap: 2px 14px; } }
</style>

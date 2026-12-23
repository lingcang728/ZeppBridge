<script setup lang="ts">
/* 概览「身体年龄」卡的内容：估算年龄、比实际小几岁、从实际走到估算的那条尺子，和那一页写的是同一组数。
   还没揭晓的第一份结果、算不出来时，大数是「–」，旁边写该做什么。 */
import { computed } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import AgeRuler from './AgeRuler.vue';
import { ageText, plainYears, shownAges, splitUnit } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: BodyAgeReport | null; /** 有没有可以给人看的结果。 */ open: boolean }>();
const t = useBodyAgeText();
const ages = computed(() => (props.open ? shownAges(props.report) : null));
const unit = computed(() => splitUnit(t.value.ageValue));
const say = computed(() => {
  if (ages.value) { const { difference } = ages.value; return difference < 0 ? t.value.younger(plainYears(difference)) : difference > 0 ? t.value.older(plainYears(difference)) : t.value.same; }
  return !props.report ? '' : props.report.status === 'ready' ? t.value.revealFirst : t.value.miniStatus[props.report.status];
});
</script>

<template>
  <div class="age-brief">
    <div class="read"><span class="value"><template v-if="ages"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ ageText(ages.estimated) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></template><strong v-else>–</strong></span><span v-if="say" class="say">{{ say }}</span></div>
    <AgeRuler v-if="ages" :report="report!" compact />
  </div>
</template>

<style scoped>
.age-brief { display: grid; gap: 14px; min-width: 0; }
.read { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; }
.value { display: flex; align-items: baseline; gap: 5px; }
strong { color: var(--ink); font-family: var(--font-num); font-size: 44px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.02em; line-height: 1.1; }
small { color: var(--muted); font-size: var(--fs-sm); }
.say { color: var(--ink); font-size: var(--fs-md); font-weight: 600; line-height: 1.4; }
</style>

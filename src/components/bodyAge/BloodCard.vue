<script setup lang="ts">
/* 血检年龄：和身体年龄分开的一张卡。最近一次写大，以前的列在下面，点哪一次就改哪一次。 */
import { computed, ref } from 'vue';
import type { BloodTest, LabValues } from '../../types/bodyAge';
import { formatDate } from '../../lib/format';
import BloodDialog from './BloodDialog.vue';
import Icon from '../Icon.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { ageText, plainYears, splitUnit } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ tests: BloodTest[]; save: (drawnOn: string, values: LabValues, previous: BloodTest | null) => Promise<void>; remove: (id: number) => Promise<void> }>();
const t = useBodyAgeText();
const latest = computed(() => props.tests[0] ?? null);
const day = (test: BloodTest) => formatDate(test.drawnOn, 'dated');
const verdict = (test: BloodTest) => (test.bloodAge !== null ? t.value.ageValue(ageText(test.bloodAge)) : test.actualAge === null ? t.value.blood.noAge : t.value.blood.outOfRange);
const unit = computed(() => splitUnit(t.value.ageValue));
/** 和抽血那天的实际年龄比。先各自取一位小数再减，和写出来的数对得上。 */
const gap = computed(() => {
  const test = latest.value;
  if (!test || test.bloodAge === null || test.actualAge === null) return '';
  const years = (Math.round(test.bloodAge * 10) - Math.round(test.actualAge * 10)) / 10;
  return years < 0 ? t.value.blood.younger(plainYears(years)) : years > 0 ? t.value.blood.older(plainYears(years)) : t.value.same;
});
const editing = ref<{ test: BloodTest | null; origin: HTMLElement } | null>(null);
const open = (test: BloodTest | null, event: MouseEvent) => { editing.value = { test, origin: event.currentTarget as HTMLElement }; };
</script>

<template>
  <section class="blood tone-card" aria-labelledby="blood-title">
    <header><ObjectArt name="body-blood" :size="52" /><h2 id="blood-title">{{ t.blood.title }}</h2><button type="button" class="button button-secondary" @click="open(null, $event)">{{ t.blood.add }}</button></header>
    <button v-if="latest" type="button" class="latest" @click="open(latest, $event)">
      <span v-if="latest.bloodAge !== null" class="value"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ ageText(latest.bloodAge) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></span>
      <span v-else class="none">{{ verdict(latest) }}</span>
      <span v-if="gap">{{ gap }}</span>
      <span class="when">{{ t.blood.basedOn(day(latest)) }}<Icon name="chevron-right" :size="13" /></span>
    </button>
    <p v-else>{{ t.blood.empty }}</p>
    <ul v-if="tests.length > 1" :aria-label="t.blood.history">
      <li v-for="test in tests.slice(1, 4)" :key="test.id"><button type="button" class="tabular-nums" @click="open(test, $event)"><span>{{ day(test) }}</span><b>{{ verdict(test) }}</b></button></li>
    </ul>
    <BloodDialog v-if="editing" :test="editing.test" :origin="editing.origin" :save="save" :remove="remove" @close="editing = null" />
  </section>
</template>

<style scoped>
.blood { --tone: var(--subtle); display: flex; flex-direction: column; gap: 10px; padding: 16px 18px; color: var(--ink); }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
header h2 { flex: 1; }
h2, p, ul { margin: 0; padding: 0; }
h2 { font-size: var(--fs-lg); font-weight: 700; }
p { color: var(--muted); font-size: var(--fs-sm); line-height: 1.55; }
.latest, ul button { border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.latest { display: grid; gap: 4px; margin: 0 -8px; padding: 4px 8px 6px; border-radius: 14px; font-size: var(--fs-sm); line-height: 1.5; }
.latest:hover, ul button:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.latest:focus-visible, ul button:focus-visible { outline: 2px solid var(--focus); }
.value { display: flex; align-items: baseline; gap: 5px; }
.value strong { font-family: var(--font-num); font-size: 32px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.01em; line-height: 1.12; }
.value small { color: var(--muted); font-size: var(--fs-sm); }
.none { font-size: var(--fs-xl); font-weight: 650; }
.when { display: flex; align-items: center; gap: 4px; color: var(--muted); font-size: var(--fs-xs); }
ul { list-style: none; }
ul button { display: flex; justify-content: space-between; gap: 12px; width: calc(100% + 16px); min-height: 34px; margin: 0 -8px; padding: 4px 8px; border-radius: 12px; font-size: var(--fs-sm); }
</style>

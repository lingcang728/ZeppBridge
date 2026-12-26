<script setup lang="ts">
/* 血检年龄：和身体年龄分开的一张卡。一条：最近一次的岁数，后面是每次体检的日期，点哪一天就改哪一次，右边再记一次新的。 */
import { computed, ref } from 'vue';
import type { BloodTest, LabValues } from '../../types/bodyAge';
import { formatDate } from '../../lib/format';
import BloodDialog from './BloodDialog.vue';
import ObjectArt from '../art/ObjectArt.vue';
import AgeClock from './AgeClock.vue';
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
  if (!test || test.bloodAge === null || test.actualAge === null) return null;
  const years = (Math.round(test.bloodAge * 10) - Math.round(test.actualAge * 10)) / 10;
  return { years, say: years < 0 ? t.value.blood.younger(plainYears(years)) : years > 0 ? t.value.blood.older(plainYears(years)) : t.value.same };
});
const editing = ref<{ test: BloodTest | null; origin: HTMLElement } | null>(null);
const open = (test: BloodTest | null, event: MouseEvent) => { editing.value = { test, origin: event.currentTarget as HTMLElement }; };
</script>

<template>
  <section class="blood tone-card" aria-labelledby="blood-title">
    <ObjectArt name="body-blood" :size="56" />
    <h2 id="blood-title">{{ t.blood.title }}</h2>
    <template v-if="latest">
      <span v-if="latest.bloodAge !== null" class="value"><small v-if="unit[0]">{{ unit[0] }}</small><strong>{{ ageText(latest.bloodAge) }}</strong><small v-if="unit[1]">{{ unit[1] }}</small></span>
      <span v-else class="none">{{ verdict(latest) }}</span>
      <p><span v-if="gap" class="gap" role="img" :aria-label="gap.say"><AgeClock :years="gap.years" :size="76" /></span></p>
    </template>
    <p v-else class="empty">{{ t.blood.empty }}</p>
    <ul v-if="tests.length" :aria-label="t.blood.history">
      <li v-for="test in tests.slice(0, 4)" :key="test.id"><button type="button" class="pill-button tabular-nums" :aria-label="`${t.blood.editTitle} ${day(test)}`" @click="open(test, $event)">{{ day(test) }}</button></li>
    </ul>
    <button type="button" class="button button-primary add" @click="open(null, $event)">{{ t.blood.add }}</button>
    <BloodDialog v-if="editing" :test="editing.test" :origin="editing.origin" :save="save" :remove="remove" @close="editing = null" />
  </section>
</template>

<style scoped>
.blood { --tone: var(--subtle); display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; padding: 14px 22px 14px 18px; color: var(--ink); }
h2, p, ul { margin: 0; padding: 0; }
h2 { margin-left: -6px; font-size: var(--fs-lg); font-weight: 700; }
p { flex: 1 1 180px; font-size: var(--fs-sm); line-height: 1.5; }
.gap { display: inline-grid; }
.empty { color: var(--muted); }
.value { display: flex; align-items: baseline; gap: 5px; }
.value strong { font-family: var(--font-num); font-size: 44px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.01em; line-height: 1.12; }
.value small { font-size: var(--fs-lg); font-weight: 650; }
.none { font-size: var(--fs-lg); font-weight: 650; }
ul { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; }
ul button { font-size: var(--fs-sm); }
ul button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>

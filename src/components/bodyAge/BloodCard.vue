<script setup lang="ts">
/* 血检年龄：和身体年龄分开的一张卡。最近一次写大，以前的列在下面，点哪一次就改哪一次。 */
import { computed, ref } from 'vue';
import type { BloodTest, LabValues } from '../../types/bodyAge';
import { formatDate } from '../../lib/format';
import BloodDialog from './BloodDialog.vue';
import { wholeAge } from './ageNumbers';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ tests: BloodTest[]; save: (drawnOn: string, values: LabValues, previous: BloodTest | null) => Promise<void>; remove: (id: number) => Promise<void> }>();
const t = useBodyAgeText();
const latest = computed(() => props.tests[0] ?? null);
const day = (test: BloodTest) => formatDate(test.drawnOn, 'dated');
const verdict = (test: BloodTest) => (test.bloodAge !== null ? t.value.ageValue(String(wholeAge(test.bloodAge))) : test.actualAge === null ? t.value.blood.noAge : t.value.blood.outOfRange);
const editing = ref<{ test: BloodTest | null; origin: HTMLElement } | null>(null);
const open = (test: BloodTest | null, event: MouseEvent) => { editing.value = { test, origin: event.currentTarget as HTMLElement }; };
</script>

<template>
  <section class="blood surface-card" aria-labelledby="blood-title">
    <h2 id="blood-title">{{ t.blood.title }}</h2>
    <template v-if="latest">
      <button type="button" class="latest" @click="open(latest, $event)">
        <strong :class="['tabular-nums', { 'is-text': latest.bloodAge === null }]">{{ verdict(latest) }}</strong>
        <span>{{ t.blood.basedOn(day(latest)) }}</span><span v-if="latest.actualAge !== null">{{ t.blood.then(wholeAge(latest.actualAge)) }}</span>
      </button>
      <ul v-if="tests.length > 1" class="row-list" :aria-label="t.blood.history">
        <li v-for="test in tests.slice(1, 5)" :key="test.id"><button type="button" class="row-hit past" @click="open(test, $event)"><span>{{ day(test) }}</span><b class="tabular-nums">{{ verdict(test) }}</b></button></li>
      </ul>
      <p class="hint">{{ t.blood.separate }}</p>
    </template>
    <p v-else class="empty">{{ t.blood.empty }}</p>
    <button type="button" class="button button-secondary add" @click="open(null, $event)">{{ t.blood.add }}</button>
    <BloodDialog v-if="editing" :test="editing.test" :origin="editing.origin" :save="save" :remove="remove" @close="editing = null" />
  </section>
</template>

<style scoped>
.blood { display: grid; align-content: start; justify-items: start; gap: var(--space-3); padding: 20px 24px; }
h2, p { margin: 0; }
h2 { font-size: var(--fs-md); font-weight: 600; }
.latest { display: grid; gap: 3px; margin: -6px -10px; padding: 6px 10px; border: 0; border-radius: 14px; background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; }
.latest:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.latest:focus-visible { outline: 2px solid var(--focus); }
strong { color: var(--ink); font-size: 32px; font-weight: 700; line-height: 1.25; }
strong.is-text { font-size: var(--fs-lg); font-weight: 600; }
.row-list { width: calc(100% + 24px); margin: 0 -12px; }
.past { display: flex; justify-content: space-between; gap: 12px; font-size: var(--fs-sm); }
.past b { font-weight: 600; }
.hint { color: var(--subtle); font-size: var(--fs-xs); line-height: 1.55; }
.empty { color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }
</style>

<script setup lang="ts">
/* 看关联：记过的事和第二天的身体信号。两边天数够了才给差值，范围跨过 0 就说看不出差别。 */
import { computed, ref } from 'vue';
import { BEDTIME_TAGS } from '../sleepJournal/journalCodes';
import { useSleepJournalText } from '../sleepJournal/sleepJournal.i18n';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { backend, toUserMessage } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import type { DayLink, DayLinks, LinkOutcome } from '../../types/dailyLog';

defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const words = useSleepJournalText();
const data = ref<DayLinks | null>(null);
const error = ref('');
backend.dayLinks().then((next) => { data.value = next; }, (cause) => { error.value = toUserMessage(cause, ''); });

const nameOf = (tag: string) => {
  if (tag === 'late_caffeine') return t.value.lateCaffeine;
  if (tag === 'strength') return t.value.strength;
  const known = BEDTIME_TAGS.find((each) => `bedtime_${each.code}` === tag);
  return known ? words.value.tag[known.key] : tag;
};
const UNIT: Record<string, string> = { sleep_hrv: 'ms', sleep_rhr: 'bpm' };
/** 哪边算好：只有夜间静息心率是低的好。 */
const good = (outcome: LinkOutcome) => (outcome.metric === 'sleep_rhr' ? outcome.delta < 0 : outcome.delta > 0);
const signed = (value: number) => formatNumber(value, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const clearOnes = (link: DayLink) => link.outcomes.filter((outcome) => outcome.clear);
const links = computed(() => data.value?.links ?? []);
</script>

<template>
  <div class="links-panel">
    <PanelHead :title="t.linksTitle" :back="t.back" @back="emit('back')" />
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <div v-else-if="data && !links.length" class="empty"><strong>{{ t.linksEmpty }}</strong><span>{{ t.linksEmptyHint }}</span></div>
    <template v-else-if="data">
      <p class="intro">{{ t.linksIntro }}</p>
      <ul>
        <li v-for="link in links" :key="link.tag" :class="{ faint: !clearOnes(link).length }">
          <div class="what"><strong>{{ nameOf(link.tag) }}</strong><small>{{ t.dayCount(link.days_with, link.days_without) }}</small></div>
          <div v-if="clearOnes(link).length" class="results">
            <span v-for="outcome in clearOnes(link)" :key="outcome.metric" :class="good(outcome) ? 'good' : 'bad-way'">
              <small>{{ t.outcomes[outcome.metric] }}</small>
              <b>{{ signed(outcome.delta) }}<em v-if="UNIT[outcome.metric]"> {{ UNIT[outcome.metric] }}</em></b>
              <small>{{ t.range(signed(outcome.low), signed(outcome.high)) }}</small>
            </span>
          </div>
          <span v-else class="none">{{ link.outcomes.length ? t.noDifference : t.needDays(data.min_days) }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.links-panel { display: grid; gap: 14px; }
.intro { margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; white-space: pre-line; }
ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 18px; padding: 12px 16px; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
li.faint { background: none; box-shadow: inset 0 0 0 1px var(--mat-line); }
.what { display: grid; gap: 2px; min-width: 0; }
.what strong { color: var(--ink); font-size: var(--fs-md); }
small, .none { color: var(--muted); font-size: var(--fs-xs); }
.none { font-size: var(--fs-sm); }
.results { display: flex; flex-wrap: wrap; gap: 6px 20px; }
.results > span { display: grid; justify-items: start; }
.results b { font-size: var(--fs-xl); font-variant-numeric: tabular-nums; line-height: 1.2; }
.results em { font-size: .6em; font-style: normal; }
.good b { color: var(--accent); }
.bad-way b { color: var(--warning); }
.empty { display: grid; justify-items: center; gap: 6px; padding: 40px 16px; color: var(--muted); text-align: center; }
.empty strong { color: var(--ink); font-size: var(--fs-lg); }
.bad { margin: 0; color: var(--danger); }
</style>

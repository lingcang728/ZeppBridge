<script setup lang="ts">
/**
 * 看关联：上面挑一件记过的事，下面看有它的日子和没有它的日子差多少。
 *
 * 后端只给两边的差和范围，不给各自的平均数，所以两根条比的是长短差：左头淡出表示不是从 0 画起，
 * 「没有」那根停在中线，「有」那根多出来或短一截，细线是这个差的范围。
 */
import { computed, ref } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import SegmentTrack from '../SegmentTrack.vue';
import { BEDTIME_TAGS, tagSvg } from '../sleepJournal/journalCodes';
import { useSleepJournalText } from '../sleepJournal/sleepJournal.i18n';
import PanelHead from './daily/PanelHead.vue';
import Swap from './daily/Swap.vue';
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

const tagOf = (tag: string) => BEDTIME_TAGS.find((each) => `bedtime_${each.code}` === tag);
const nameOf = (tag: string) => {
  if (tag === 'late_caffeine') return t.value.lateCaffeine;
  if (tag === 'strength') return t.value.strength;
  const known = tagOf(tag);
  return known ? words.value.tag[known.key] : tag;
};
/* 每件事同一套双色小图标、同一种墨色：咖啡因用睡前标签里的那只杯子，力量补一只哑铃。 */
const DUMBBELL = '<rect class="t" x="7.5" y="10.5" width="9" height="3" rx="1"/><rect class="m" x="5" y="5" width="3.6" height="14" rx="1.6"/><rect class="m" x="15.4" y="5" width="3.6" height="14" rx="1.6"/><rect class="h" x="1.8" y="8.2" width="2.4" height="7.6" rx="1.1"/><rect class="h" x="19.8" y="8.2" width="2.4" height="7.6" rx="1.1"/>';
const glyph = (tag: string) => {
  const known = tagOf(tag === 'late_caffeine' ? 'bedtime_12' : tag) ?? BEDTIME_TAGS.find((each) => each.key === 'other')!;
  return tagSvg({ ...known, paths: tag === 'strength' ? DUMBBELL : known.paths, color: 'currentColor' });
};
const UNIT: Record<string, string> = { sleep_hrv: 'ms', sleep_rhr: 'bpm' };
/** 哪边算好：只有夜间静息心率是低的好。 */
const good = (outcome: LinkOutcome) => (outcome.metric === 'sleep_rhr' ? outcome.delta < 0 : outcome.delta > 0);
const amount = (value: number, metric: string) => `${formatNumber(Math.abs(value), { maximumFractionDigits: 1 })}${UNIT[metric] ? ` ${UNIT[metric]}` : ''}`;
const missing = (link: DayLink) => Math.max(0, data.value!.min_days - Math.min(link.days_with, link.days_without));

const links = computed(() => data.value?.links ?? []);
const picked = ref<string | null>(null);
const link = computed(() => links.value.find((each) => each.tag === picked.value) ?? links.value[0]);
const metric = ref<LinkOutcome['metric'] | null>(null);
/** 换一件事时尽量留在同一项上；没有就先看差得明白的那项。 */
const outcome = computed(() => link.value?.outcomes.find((each) => each.metric === metric.value) ?? link.value?.outcomes.find((each) => each.clear) ?? link.value?.outcomes[0]);
/** 差值落在条上的哪里（%）：中线 60，范围最远的一头不出条。 */
const MIDDLE = 60;
const place = (value: number) => {
  const { low, high } = outcome.value!;
  return MIDDLE + (value / Math.max(Math.abs(low), Math.abs(high), 0.1)) * 32;
};
</script>

<template>
  <div class="links-panel">
    <PanelHead :title="t.links" :back="t.back" @back="emit('back')" />
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <div v-else-if="data && !link" class="empty"><ObjectArt name="log-links" :size="110" /><strong>{{ t.linksEmpty }}</strong><span>{{ t.linksEmptyHint }}</span></div>
    <template v-else-if="data && link">
      <div class="things" role="radiogroup" :aria-label="t.links">
        <button v-for="each in links" :key="each.tag" type="button" role="radio" :aria-checked="each === link" :class="{ on: each === link }" @click="picked = each.tag">
          <!-- eslint-disable-next-line vue/no-v-html -- 图标是源码里写死的路径，不含外来内容 -->
          <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" v-html="glyph(each.tag)" />
          <span>{{ nameOf(each.tag) }}</span>
        </button>
      </div>

      <section class="stage" aria-live="polite">
        <Swap :id="`${link.tag}${outcome?.metric}`">
          <p v-if="outcome" class="says">
            <span>{{ t.nextDay(t.outcomes[outcome.metric]) }}</span>
            <strong v-if="outcome.clear" :class="good(outcome) ? 'good' : 'worse'">{{ (outcome.delta > 0 ? t.higher : t.lower)(amount(outcome.delta, outcome.metric)) }}</strong>
            <strong v-else>{{ t.noDifference }}</strong>
          </p>
          <p v-else class="says"><span>{{ t.linksNeed }}</span><strong>{{ t.daysLeft(missing(link)) }}</strong></p>
        </Swap>

        <Swap :id="outcome ? 'bars' : 'dots'" class="sides">
          <div v-if="outcome" class="bars">
            <span>{{ t.daysWith(link.days_with) }}</span>
            <div class="bar"><i :class="outcome.clear ? (good(outcome) ? 'good' : 'worse') : ''" :style="{ transform: `translateX(${place(outcome.delta) - 100}%)` }" />
              <em :style="{ left: `${place(outcome.low)}%`, right: `${100 - place(outcome.high)}%` }" /></div>
            <span>{{ t.daysWithout(link.days_without) }}</span>
            <div class="bar"><i :style="{ transform: `translateX(${MIDDLE - 100}%)` }" /></div>
          </div>
          <div v-else class="bars">
            <template v-for="side in [[t.daysWith(link.days_with), link.days_with], [t.daysWithout(link.days_without), link.days_without]] as const" :key="side[0]">
              <span>{{ side[0] }}</span>
              <div class="dots"><u v-for="n in data.min_days" :key="n" :class="{ on: n <= side[1] }" /></div>
            </template>
          </div>
        </Swap>

        <SegmentTrack v-if="link.outcomes.length > 1" :model-value="outcome!.metric" :items="link.outcomes.map((each) => ({ value: each.metric, label: t.outcomes[each.metric] }))"
          :aria-label="t.links" compact @update:model-value="(next) => { metric = next; }" />
      </section>
      <p class="caveat">{{ t.linksCaveat }}</p>
    </template>
  </div>
</template>

<style scoped>
.links-panel { display: grid; gap: 14px; user-select: none; }
.things { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 8px; }
.things svg { transition: scale var(--dur-base) var(--ease-out); }
.things .on svg { scale: 1.1; }
.things button { display: grid; grid-template-rows: 36px 1fr; align-items: center; justify-items: center; gap: 6px; min-width: 0; padding: 10px 8px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--muted); font: 600 var(--fs-sm) / 1.25 var(--font-sans); text-align: center; cursor: pointer; transition: background var(--dur-base) ease, color var(--dur-base) ease, scale 200ms var(--ease-out); }
.things button > span { max-width: 100%; text-wrap: balance; overflow-wrap: break-word; hyphens: auto; }
.things button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.things button:active { scale: .96; }
.things .on, .things .on:hover { background: color-mix(in srgb, var(--ink) 14%, transparent); color: var(--ink); }
.things button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

/* 三行固定：话、两边的长短、换哪一项。只有一项可看时最后一行空着，前两行不跳位置。 */
.stage { display: grid; grid-template-rows: auto 1fr minmax(36px, auto); gap: 18px; justify-items: start; min-height: 250px; padding: 20px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.stage > :deep(.swap), .bars { width: 100%; }
.sides { align-self: center; }
.says { display: grid; gap: 4px; margin: 0; }
.says span { color: var(--muted); font-size: var(--fs-md); }
.says strong { color: var(--ink); font-size: 34px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.says .good { color: var(--accent); }
.says .worse { color: var(--warning); }
.bars { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px 14px; color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.bar { position: relative; height: 26px; overflow: hidden; border-radius: 13px; -webkit-mask-image: linear-gradient(90deg, transparent, #000 26%); mask-image: linear-gradient(90deg, transparent, #000 26%); }
.bar i { position: absolute; inset: 0; border-radius: 13px; background: color-mix(in srgb, var(--ink) 26%, transparent); transition: transform var(--dur-std) var(--ease-out), background var(--dur-base) ease; }
.bar .good { background: var(--accent); }
.bar .worse { background: var(--warning); }
.bar em { position: absolute; top: 12px; height: 2px; border-radius: 1px; background: var(--ink); opacity: .45; }
.dots { display: flex; gap: 8px; }
.dots u { width: 26px; height: 26px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 10%, transparent); transition: background var(--dur-base) ease; }
.dots .on { background: var(--accent); }
.caveat { margin: 0; color: var(--subtle); font-size: var(--fs-xs); text-align: center; }
.empty { display: grid; justify-items: center; gap: 6px; padding: 24px 16px 36px; color: var(--muted); text-align: center; }
.empty strong { color: var(--ink); font-size: var(--fs-lg); }
.bad { margin: 0; color: var(--danger); }
@media (max-width: 520px) { .things { grid-template-columns: repeat(2, minmax(0, 1fr)); } .bars { grid-template-columns: minmax(0, 1fr); gap: 6px; } .bars > div + span { margin-top: 8px; } .says strong { font-size: 28px; } }
@media (prefers-reduced-motion: reduce) { .bar i, .things svg { transition: none; } }
</style>

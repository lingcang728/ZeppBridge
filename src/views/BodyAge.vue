<script setup lang="ts">
/**
 * 身体年龄（/body-age）：睡眠、步数、有氧、力量、最大摄氧量、静息心率六项，按公开研究换算成岁数，加起来就是总差。
 *
 * 主角是一台老虎机：拉下拉杆，滚轮停在估算年龄上。第一份结果先停在「?」等人来拉；以后更新了直接显示新数字，只提示能再拉一次；
 * 手动重算完自动滚。血检年龄是另一张卡，两个数不合并。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeSettings } from '../types/bodyAge';
import AboutButton from '../components/bodyAge/AboutButton.vue';
import BloodCard from '../components/bodyAge/BloodCard.vue';
import FactorDetail from '../components/bodyAge/FactorDetail.vue';
import FactorTiles from '../components/bodyAge/FactorTiles.vue';
import RecalcDialog from '../components/bodyAge/RecalcDialog.vue';
import SlotMachine from '../components/bodyAge/SlotMachine.vue';
import Icon from '../components/Icon.vue';
import PageHeader from '../components/PageHeader.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { useBodyAgeText } from '../components/bodyAge/bodyAge.i18n';
import { plainYears, shownYears, signedYears, wholeAge } from '../components/bodyAge/ageNumbers';
import { markPlayed, resultState } from '../components/bodyAge/played';
import { useBodyAge } from '../components/bodyAge/useBodyAge';
import { useSyncController } from '../composables/useSyncController';
import { formatNumber } from '../lib/format';
import { toUserMessage } from '../lib/bridge';

defineOptions({ name: 'BodyAge' });
const t = useBodyAgeText();
const { overview, report, error, load, saveSettings, saveBlood, removeBlood } = useBodyAge();
const { canIncrementalSync, runSync } = useSyncController();

const ready = computed(() => report.value?.status === 'ready');
const age = computed(() => (ready.value ? wholeAge(report.value!.estimatedAge!) : null));
const years = computed(() => shownYears(report.value));
/* 总差用六个格子加起来的那个数，两处永远对得上。 */
const total = computed(() => Math.round([...years.value.values()].reduce((sum, one) => sum + one, 0) * 10) / 10);
const verdict = computed(() => (total.value < 0 ? t.value.younger(plainYears(total.value)) : total.value > 0 ? t.value.older(plainYears(total.value)) : t.value.same));

const picked = ref<AgeFactor | null>(null);
/** 没点过时先讲影响最大的那一项。 */
const strongest = computed<AgeFactor>(() => {
  const rows = [...years.value].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return rows[0]?.[0] ?? report.value?.factors.find((one) => one.status !== 'counted')?.factor ?? 'sleep';
});
const selected = computed(() => picked.value ?? strongest.value);
const detail = computed(() => report.value?.factors.find((one) => one.factor === selected.value) ?? null);

const machine = ref<InstanceType<typeof SlotMachine> | null>(null);
const lit = ref<AgeFactor | null>(null);
/** 机器在转。 */
const moving = ref(false);
/** 在同步、在重算。 */
const busy = ref(false);
const syncing = ref(false);
const state = computed(() => (ready.value ? resultState(report.value!) : null));
const settled = computed(() => ready.value && !moving.value && !busy.value && state.value !== 'first');
const hint = computed(() => (moving.value || busy.value ? '' : state.value === 'first' ? t.value.pullFirst : state.value === 'fresh' ? t.value.pullFresh : ''));

const rest = () => (age.value === null ? machine.value?.still(null, '–') : state.value === 'first' ? machine.value?.still(null, '?') : machine.value?.still(age.value));
const play = async () => {
  if (age.value === null || !report.value) return;
  const landing = machine.value?.play(age.value);
  await landing;
  if (report.value) markPlayed(report.value);
};
const pull = () => { if (!busy.value) void play(); };
onMounted(() => { void rest(); });
watch(report, async (next, before) => {
  if (busy.value || (before && next && before.estimatedAge === next.estimatedAge && before.status === next.status && moving.value)) return;
  await nextTick();
  void rest();
});

const form = ref<HTMLElement | null>(null);
const failed = ref<string | null>(null);
const recalculate = async (settings: BodyAgeSettings, syncFirst: boolean) => {
  form.value = null;
  if (busy.value) return;
  busy.value = true;
  failed.value = null;
  try {
    if (syncFirst) {
      syncing.value = true;
      void machine.value?.spin();
      const synced = await runSync('incremental', undefined, { silent: true, waited: true }).catch(() => null);
      syncing.value = false;
      if (!synced) failed.value = t.value.syncMissed;
    }
    await saveSettings(settings);
    picked.value = null;
    if (age.value === null) await rest(); else await play();
  } catch (cause) {
    failed.value = toUserMessage(cause, t.value.loadFailed);
    await rest();
  } finally {
    syncing.value = false;
    busy.value = false;
  }
};
const answerStrength = async (always: boolean) => {
  if (!overview.value) return;
  await recalculate({ ...overview.value.settings, strengthConfirmed: always }, false);
};
const openForm = (event: MouseEvent) => { form.value = event.currentTarget as HTMLElement; };
</script>

<template>
  <section class="page body-age-page" aria-labelledby="body-age-title">
    <PageHeader title-id="body-age-title" :title="t.title">
      <div v-if="report" class="actions">
        <span v-if="overview?.paused" class="paused">{{ t.paused[overview.paused] }}</span>
        <AboutButton />
        <button type="button" class="pill-button" :disabled="busy" @click="openForm"><Icon name="refresh" :size="15" />{{ t.recalculate }}</button>
      </div>
    </PageHeader>
    <p v-if="error || failed" class="alert" role="alert">
      <Icon name="warning" :size="14" />{{ error || failed }}
      <button v-if="error" type="button" class="button button-secondary" @click="load()">{{ t.retry }}</button>
    </p>

    <div v-if="report && overview" class="layout">
      <div class="result">
        <SlotMachine ref="machine" :report="report" :label="age === null || state === 'first' ? t.ageAriaEmpty : t.ageAria(age)" :pull-label="t.pull" :plate="t.estimated" :live="age !== null && !busy" @pull="pull" @pick="picked = $event" @light="lit = $event" @moving="moving = $event" />
        <div class="under">
          <div v-if="ready" :class="['verdict', { 'is-on': settled }]" :aria-hidden="!settled">
            <p class="difference">{{ verdict }}</p>
            <dl class="facts tabular-nums">
              <div><dt>{{ t.actualLabel }}</dt><dd>{{ wholeAge(report.actualAge!) }}</dd></div>
              <div><dt>{{ t.rangeLabel }}</dt><dd>{{ wholeAge(report.range![0]) }}–{{ wholeAge(report.range![1]) }}</dd></div>
              <div><dt>{{ t.completenessLabel }}</dt><dd>{{ formatNumber(report.completeness, { style: 'percent' }) }}</dd></div>
            </dl>
          </div>
          <div v-else class="verdict is-on">
            <p class="difference">{{ t.statusTitle[report.status as 'needs_profile'] }}</p>
            <p class="missing">{{ t.statusBody[report.status as 'needs_profile'] }}</p>
            <button v-if="report.status !== 'not_enough_data'" type="button" class="button button-primary" :disabled="busy" @click="openForm">{{ t.fill }}</button>
          </div>
          <p :class="['hint', { 'is-on': hint || syncing, 'is-first': state === 'first' }]" role="status">{{ syncing ? t.syncing : hint }}</p>
        </div>
      </div>

      <div class="factors">
        <FactorTiles :report="report" :years="years" :selected="selected" :lit="lit" @pick="picked = $event" />
        <Transition name="swap" mode="out-in">
          <FactorDetail v-if="detail" :key="selected" :one="detail" :report="report" :settings="overview.settings" :years="years.get(selected) ?? null" :busy="busy" @strength="answerStrength" />
        </Transition>
      </div>

      <section v-if="ready && report.windowDays > 30" class="recent surface-card" aria-labelledby="recent-title">
        <h2 id="recent-title">{{ t.recentTitle }}</h2>
        <template v-if="report.recent">
          <p class="recent-age">{{ t.recentAge(wholeAge(report.recent.estimatedAge)) }}</p>
          <p class="recent-line">{{ Math.abs(report.recent.differenceYears) < 0.05 ? t.recentSame(report.windowDays) : report.recent.differenceYears < 0 ? t.recentYounger(report.windowDays, plainYears(report.recent.differenceYears)) : t.recentOlder(report.windowDays, plainYears(report.recent.differenceYears)) }}</p>
          <p v-if="report.recent.movers.length" class="movers tabular-nums"><span v-for="[factor, change] in report.recent.movers" :key="factor">{{ t.factors[factor] }}<b>{{ t.years(signedYears(change)) }}</b></span></p>
        </template>
        <p v-else class="recent-line">{{ t.recentMissing }}</p>
      </section>
      <BloodCard class="blood-card" :tests="overview.bloodTests" :save="saveBlood" :remove="removeBlood" />
    </div>
    <SkeletonBlock v-else-if="!error" height="520px" />

    <RecalcDialog v-if="form && overview" :settings="overview.settings" :birth-year-hint="overview.birthYearHint" :can-sync="canIncrementalSync" :origin="form" @close="form = null" @save="recalculate" />
  </section>
</template>

<style scoped>
.body-age-page.page { display: grid; gap: var(--space-4); align-content: start; }
.paused { color: var(--muted); font-size: var(--fs-sm); }
.actions { display: flex; align-items: center; gap: 10px; }
.alert { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin: 0; padding: 9px 13px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); color: var(--muted); font-size: var(--fs-sm); }
.alert .button { margin-left: auto; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: var(--space-4) var(--space-6); }
.result { display: grid; align-content: center; gap: 30px; min-width: 0; }
p, h2, dl, dd { margin: 0; }
.under { display: grid; justify-items: center; text-align: center; }
.under > * { grid-area: 1 / 1; }
.verdict { display: grid; justify-items: center; gap: 14px; opacity: 0; transform: translateY(8px); transition: opacity 420ms var(--ease-leave), transform 520ms var(--ease-out); }
.verdict.is-on { opacity: 1; transform: none; }
.difference { font-size: var(--fs-3xl); font-weight: 600; line-height: 1.35; text-wrap: balance; }
.facts { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 30px; }
.facts dt { color: var(--muted); font-size: var(--fs-sm); }
.facts dd { margin-top: 2px; font-size: var(--fs-xl); font-weight: 600; }
.missing { max-width: 420px; color: var(--muted); font-size: var(--fs-md); line-height: 1.6; }
/* 第一次在结论的位置上；以后更新了，提示排在结论下面。 */
.hint { align-self: start; color: var(--muted); font-size: var(--fs-md); opacity: 0; transition: opacity 320ms var(--ease-leave); pointer-events: none; }
.hint:not(.is-first) { grid-row: 2; min-height: 1.6em; margin-top: 12px; font-size: var(--fs-sm); }
.hint.is-first { font-size: var(--fs-xl); font-weight: 600; color: var(--ink); }
.hint.is-on { opacity: 1; }
.factors { display: grid; grid-template-rows: auto 1fr; gap: var(--space-3); min-width: 0; }
.recent { display: grid; align-content: start; gap: 6px; padding: 20px 24px; }
.recent h2 { font-size: var(--fs-md); font-weight: 600; }
.recent-age { margin-top: 6px; font-size: var(--fs-2xl); font-weight: 600; line-height: 1.35; }
.recent-line { color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }
.movers { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.movers span { padding: 6px 12px; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); font-size: var(--fs-sm); }
.movers b { margin-left: 8px; color: var(--ink); font-weight: 600; }
.swap-enter-active, .swap-leave-active { transition: opacity 160ms var(--ease-leave); }
.swap-enter-from, .swap-leave-to { opacity: 0; }
@media (max-width: 1020px) { .layout { grid-template-columns: minmax(0, 1fr); } }
</style>

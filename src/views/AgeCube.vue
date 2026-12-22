<script setup lang="ts">
/**
 * 年龄魔方（/age-cube）：六面 = 睡眠、步数、有氧、力量、最大摄氧量、静息心率，按公开研究换算成岁数，加起来就是总差。
 *
 * 动画只在算出新结果时放：第一次、每周一更新以后第一次打开、手动重算。平时直接显示拼好的数字。
 * 血检年龄是另一张卡，两个数不合并。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeReport, BodyAgeSettings } from '../types/bodyAge';
import AboutButton from '../components/ageCube/AboutButton.vue';
import BloodCard from '../components/ageCube/BloodCard.vue';
import CubeStage from '../components/ageCube/CubeStage.vue';
import FactorDetail from '../components/ageCube/FactorDetail.vue';
import FactorTiles from '../components/ageCube/FactorTiles.vue';
import RecalcDialog from '../components/ageCube/RecalcDialog.vue';
import Icon from '../components/Icon.vue';
import PageHeader from '../components/PageHeader.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { useAgeCubeText } from '../components/ageCube/ageCube.i18n';
import { plainYears, shownYears, signedYears, wholeAge } from '../components/ageCube/ageNumbers';
import type { StagePose } from '../components/ageCube/cubeStage';
import { hasPlayed, markPlayed } from '../components/ageCube/played';
import { useBodyAge } from '../components/ageCube/useBodyAge';
import { useSyncController } from '../composables/useSyncController';
import { formatNumber } from '../lib/format';
import { toUserMessage } from '../lib/bridge';
import { whenMotionIdle } from '../lib/motion/budget';

defineOptions({ name: 'AgeCube' });
const t = useAgeCubeText();
const { overview, report, error, load, saveSettings, saveBlood, removeBlood } = useBodyAge();
const { canIncrementalSync, runSync } = useSyncController();

const ready = computed(() => report.value?.status === 'ready');
const age = computed(() => (ready.value ? wholeAge(report.value!.estimatedAge!) : null));
const years = computed(() => shownYears(report.value));
/* 总差用六个格子加起来的那个数，两处永远对得上。 */
const total = computed(() => Math.round([...years.value.values()].reduce((sum, one) => sum + one, 0) * 10) / 10);
const verdict = computed(() => (total.value < 0 ? t.value.younger(plainYears(total.value)) : total.value > 0 ? t.value.older(plainYears(total.value)) : t.value.same));

const picked = ref<AgeFactor | null>(null);
/** 没点过时先讲影响最大的那一面。 */
const strongest = computed<AgeFactor>(() => {
  const rows = [...years.value].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return rows[0]?.[0] ?? report.value?.factors.find((one) => one.status !== 'counted')?.factor ?? 'sleep';
});
const selected = computed(() => picked.value ?? strongest.value);
const detail = computed(() => report.value?.factors.find((one) => one.factor === selected.value) ?? null);

const stage = ref<InstanceType<typeof CubeStage> | null>(null);
const pose = ref<StagePose>('cube');
const lit = ref<AgeFactor | null>(null);
/** 魔方还在拧（同步、重算）时，数字和说明先收着。 */
const busy = ref(false);
const syncing = ref(false);
const settled = computed(() => ready.value && pose.value === 'number');
const pick = (factor: AgeFactor) => { picked.value = factor; stage.value?.look(factor); };

/* 这一份结果放过动画没有：没放过就放一遍，放过直接摆好。 */
let shown: BodyAgeReport | null = null;
const present = async (next: BodyAgeReport | null, always = false) => {
  await nextTick();
  if (!next || !stage.value || (next === shown && !always)) return;
  shown = next;
  if (age.value === null) { stage.value.still(null); return; }
  if (!always && hasPlayed(next)) { stage.value.still(age.value); return; }
  markPlayed(next);
  await whenMotionIdle();
  await stage.value?.play(age.value);
};
onMounted(() => { void present(report.value); });
watch(report, (next) => { if (!busy.value) void present(next); });

const form = ref<HTMLElement | null>(null);
const failed = ref<string | null>(null);
const recalculate = async (settings: BodyAgeSettings, syncFirst: boolean) => {
  form.value = null;
  if (busy.value) return;
  busy.value = true;
  failed.value = null;
  try {
    // 数字先飞回来拼成魔方，同步多久就拧多久。
    if (pose.value === 'number') await stage.value?.toCube();
    if (syncFirst) {
      syncing.value = true;
      stage.value?.spin();
      const synced = await runSync('incremental', undefined, { silent: true, waited: true }).catch(() => null);
      syncing.value = false;
      if (!synced) failed.value = t.value.syncMissed;
    }
    await saveSettings(settings);
    picked.value = null;
    await present(report.value, true);
  } catch (cause) {
    failed.value = toUserMessage(cause, t.value.loadFailed);
    stage.value?.still(age.value);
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
  <section class="page age-cube-page" aria-labelledby="age-cube-title">
    <PageHeader title-id="age-cube-title" :title="t.title">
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
        <p :class="['heading', { 'is-on': settled }]">{{ t.estimated }}</p>
        <CubeStage ref="stage" :report="report" :label="age === null ? t.cubeAriaEmpty : t.cubeAria(age)" @pick="pick" @light="lit = $event" @pose="pose = $event" />
        <div v-if="ready" :class="['verdict', { 'is-on': settled || pose === 'cube' }]">
          <p class="difference">{{ verdict }}</p>
          <p class="facts tabular-nums">
            <span>{{ t.actualAge(wholeAge(report.actualAge!)) }}</span><span>{{ t.range(wholeAge(report.range![0]), wholeAge(report.range![1])) }}</span>
            <span>{{ t.completeness(formatNumber(report.completeness, { style: 'percent' })) }}</span><span>{{ t.windowDays(report.windowDays) }}</span>
          </p>
          <button v-if="!busy" type="button" class="pill-button quiet" @click="pose === 'number' ? stage?.toCube() : stage?.play(age!, true)">{{ pose === 'number' ? t.toCube : t.toNumber }}</button>
        </div>
        <div v-else class="verdict is-on">
          <p class="difference">{{ t.statusTitle[report.status as 'needs_profile'] }}</p>
          <p class="facts"><span>{{ t.statusBody[report.status as 'needs_profile'] }}</span></p>
          <button v-if="report.status !== 'not_enough_data'" type="button" class="button button-primary" :disabled="busy" @click="openForm">{{ t.fill }}</button>
        </div>
        <p v-if="syncing" class="syncing" role="status">{{ t.syncing }}</p>
      </div>

      <div class="faces">
        <Transition name="swap" mode="out-in">
          <FactorDetail v-if="detail" :key="selected" :one="detail" :report="report" :settings="overview.settings" :years="years.get(selected) ?? null" :busy="busy" @strength="answerStrength" />
        </Transition>
        <FactorTiles :report="report" :years="years" :selected="selected" :lit="lit" @pick="pick" />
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
.age-cube-page.page { display: grid; gap: var(--space-4); align-content: start; }
.paused { color: var(--muted); font-size: var(--fs-sm); }
.actions { display: flex; align-items: center; gap: 10px; }
.alert { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin: 0; padding: 9px 13px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); color: var(--muted); font-size: var(--fs-sm); }
.alert .button { margin-left: auto; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: var(--space-4) var(--space-6); }
.result { position: relative; align-self: center; text-align: center; }
p, h2 { margin: 0; }
.heading { position: absolute; top: -8px; right: 0; left: 0; color: var(--muted); font-size: var(--fs-md); opacity: 0; transition: opacity 420ms var(--ease-leave); pointer-events: none; }
.verdict { display: grid; justify-items: center; gap: 8px; opacity: 0; transform: translateY(8px); transition: opacity 420ms var(--ease-leave), transform 520ms var(--ease-out); }
.heading.is-on { opacity: 1; }
.verdict.is-on { opacity: 1; transform: none; }
.difference { font-size: var(--fs-3xl); font-weight: 600; line-height: 1.35; text-wrap: balance; }
.facts { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 16px; max-width: 480px; color: var(--muted); font-size: var(--fs-sm); line-height: 1.55; }
.syncing { position: absolute; right: 0; bottom: 14px; left: 0; color: var(--muted); font-size: var(--fs-sm); }
.faces { display: grid; grid-template-rows: 1fr auto; gap: var(--space-3); min-width: 0; }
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

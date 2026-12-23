<script setup lang="ts">
/**
 * 身体年龄（/body-age）：睡眠、步数、有氧、力量、最大摄氧量、静息心率六项，按公开研究换算成岁数，加起来就是总差。
 *
 * 一整张卡：左边是估算年龄和一根拉杆，竖条从实际年龄一项一段走到估算年龄，每一段连到右边自己那一行（AgeFlow），点开能拖着看。
 * 第一份结果先不揭晓，点了才滚；以后更新了直接显示新数字；手动重算完自动滚。血检年龄是下面另一条，两个数不合并。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeSettings } from '../types/bodyAge';
import AgeLever from '../components/bodyAge/AgeLever.vue';
import AgeReels from '../components/bodyAge/AgeReels.vue';
import AboutButton from '../components/bodyAge/AboutButton.vue';
import BloodCard from '../components/bodyAge/BloodCard.vue';
import FactorDetail from '../components/bodyAge/FactorDetail.vue';
import AgeFlow from '../components/bodyAge/AgeFlow.vue';
import RecalcDialog from '../components/bodyAge/RecalcDialog.vue';
import BuildText from '../components/BuildText.vue';
import { SEGMENT_GAP_MS } from '../components/bodyAge/assemble';
import Icon from '../components/Icon.vue';
import PageHeader from '../components/PageHeader.vue';
import EmptyState from '../components/EmptyState.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { useBodyAgeText } from '../components/bodyAge/bodyAge.i18n';
import { ageText, plainYears, shownAges, shownYears, splitUnit } from '../components/bodyAge/ageNumbers';
import { resultTone } from '../components/bodyAge/factors';
import { markPlayed, resultState } from '../components/bodyAge/played';
import { useBodyAge } from '../components/bodyAge/useBodyAge';
import { useSyncController } from '../composables/useSyncController';
import { toUserMessage } from '../lib/bridge';

defineOptions({ name: 'BodyAge' });
const t = useBodyAgeText();
const { overview, report, error, load, saveSettings, saveBlood, removeBlood } = useBodyAge();
const { canIncrementalSync, runSync } = useSyncController();

const ready = computed(() => report.value?.status === 'ready');
const ages = computed(() => shownAges(report.value));
const age = computed(() => ages.value?.estimated ?? null);
const years = computed(() => shownYears(report.value));
const total = computed(() => ages.value?.difference ?? 0);
const verdict = computed(() => (total.value < 0 ? t.value.younger(plainYears(total.value)) : total.value > 0 ? t.value.older(plainYears(total.value)) : t.value.same));
const unit = computed(() => splitUnit(t.value.ageValue));

const picked = ref<{ factor: AgeFactor; origin: HTMLElement } | null>(null);
const detail = computed(() => report.value?.factors.find((one) => one.factor === picked.value?.factor) ?? null);

/** 这次进来滚过没有：滚过才逐词落下那句话。 */
const rolled = ref(false);
const onMoving = (on: boolean) => { moving.value = on; if (on) rolled.value = true; };
const wheels = ref<InstanceType<typeof AgeReels> | null>(null);
/** 数字在滚。 */
const moving = ref(false);
/** 在同步、在重算。 */
const busy = ref(false);
const syncing = ref(false);
const state = computed(() => (ready.value ? resultState(report.value!) : null));
/** 第一份结果还没揭晓。 */
const sealed = computed(() => state.value === 'first' && !moving.value && !busy.value);
const tone = computed(() => resultTone(sealed.value ? null : ages.value?.difference ?? null));
/** 近 30 天的数：按写出来的总数加差值，和大数相减对得上。 */
const recent = computed(() => {
  const one = report.value?.recent;
  return one && ages.value && report.value!.windowDays > 30 ? ageText(Math.round((ages.value.estimated + Math.round(one.differenceYears * 10) / 10) * 10) / 10) : null;
});
const settled = computed(() => ready.value && !moving.value && !busy.value && state.value !== 'first');

const rest = () => wheels.value?.still(state.value === 'first' ? null : age.value);
const play = async (power = 0) => {
  if (age.value === null || !report.value) return;
  const landing = wheels.value?.play(age.value, power);
  await landing;
  if (report.value) markPlayed(report.value);
};
const pull = (power: number) => { if (!busy.value) void play(power); };
const roll = () => { if (!busy.value && age.value !== null && !wheels.value?.skip()) void play(); };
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
      void wheels.value?.spin();
      const synced = await runSync('incremental', undefined, { silent: true, waited: true }).catch(() => null);
      syncing.value = false;
      if (!synced) failed.value = t.value.syncMissed;
    }
    await saveSettings(settings);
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
        <AboutButton :report="report" />
        <button type="button" class="pill-button" :disabled="busy" @click="openForm"><Icon name="refresh" :size="15" />{{ t.recalculate }}</button>
      </div>
    </PageHeader>
    <EmptyState v-if="error && !report" tone="error" :title="t.loadFailed" :message="error">
      <button type="button" class="button button-secondary" @click="load()">{{ t.retry }}</button>
    </EmptyState>
    <p v-else-if="error || failed" class="alert" role="alert">
      <Icon name="warning" :size="14" />{{ error || failed }}
      <button v-if="error" type="button" class="button button-secondary" @click="load()">{{ t.retry }}</button>
    </p>

    <div v-if="report && overview" class="layout">
      <section class="result tone-card" :style="{ '--tone': tone }" aria-labelledby="estimate-title">
        <div class="side">
          <div class="estimate">
            <h2 id="estimate-title">{{ t.estimated }}</h2>
            <button type="button" class="figure" :disabled="busy || age === null" :title="age === null || sealed ? undefined : t.replay" :aria-label="age === null || sealed ? t.ageAriaEmpty : t.ageAria(age)" @click="roll">
              <small v-if="unit[0] && !sealed && age !== null">{{ unit[0] }}</small><AgeReels ref="wheels" @moving="onMoving" /><small v-if="unit[1] && !sealed && age !== null">{{ unit[1] }}</small>
            </button>
            <AgeLever v-if="age !== null" class="lever" :label="sealed ? t.reveal : t.replay" :disabled="busy" @pull="pull" />
          </div>
          <div v-if="ready" class="under">
            <div :class="['said', { 'is-on': settled }]" :aria-hidden="!settled">
              <p class="difference"><BuildText :text="verdict" :play="settled && rolled" :delay="SEGMENT_GAP_MS * years.size" /></p>
              <p v-if="recent" class="recent">{{ t.recentTitle }}<b class="tabular-nums">{{ t.ageValue(recent) }}</b></p>
            </div>
            <div :class="['ask', { 'is-on': sealed }]" :inert="!sealed"><p class="title">{{ t.revealFirst }}</p><button type="button" class="button button-primary" @click="roll">{{ t.reveal }}</button></div>
          </div>
          <div v-else class="ask is-on">
            <p class="title">{{ t.statusTitle[report.status as 'needs_profile'] }}</p>
            <p class="why">{{ t.statusBody[report.status as 'needs_profile'] }}</p>
            <button v-if="report.status !== 'not_enough_data'" type="button" class="button button-primary" :disabled="busy" @click="openForm">{{ t.fill }}</button>
          </div>
          <p class="syncing" role="status">{{ syncing ? t.syncing : '' }}</p>
        </div>
        <AgeFlow :report="report" :years="years" :sealed="sealed || !ready" :settled="settled" :busy="busy" :can-decline="overview.settings.strengthConfirmed === null" @open="(factor, origin) => picked = { factor, origin }" @strength="answerStrength" />
      </section>
      <BloodCard :tests="overview.bloodTests" :save="saveBlood" :remove="removeBlood" />
    </div>
    <SkeletonBlock v-else-if="!error" height="520px" />

    <FactorDetail v-if="picked && detail && report && overview" :one="detail" :report="report" :settings="overview.settings" :years="sealed ? null : years.get(picked.factor) ?? null" :origin="picked.origin" @close="picked = null" />
    <RecalcDialog v-if="form && overview" :settings="overview.settings" :birth-year-hint="overview.birthYearHint" :can-sync="canIncrementalSync" :origin="form" @close="form = null" @save="recalculate" />
  </section>
</template>

<style scoped>
.body-age-page.page { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); align-content: start; }
.paused { color: var(--muted); font-size: var(--fs-sm); }
.actions { display: flex; align-items: center; gap: 10px; }
.alert { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin: 0; padding: 9px 13px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); color: var(--muted); font-size: var(--fs-sm); }
.alert .button { margin-left: auto; }
.layout { display: grid; gap: var(--space-4); }
p, h2 { margin: 0; }
h2 { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
small { color: var(--muted); font-size: var(--fs-md); font-weight: 400; }

/* 左边的数字和竖条之间留出「实际 35.4 岁」那句的位置。 */
.result { display: grid; grid-template-columns: minmax(250px, max-content) minmax(0, 1fr); gap: 20px 150px; align-items: center; padding: 18px 22px 22px 28px; }
.side { position: relative; display: grid; gap: 14px; max-width: 300px; }
.estimate { display: grid; grid-template-columns: minmax(0, max-content) auto; gap: 2px 26px; align-items: center; justify-content: start; }
.estimate > * { grid-column: 1; justify-self: start; }
.estimate > .lever { grid-area: 1 / 2 / span 2; }
.figure { display: inline-flex; align-items: baseline; gap: 8px; margin: 0 -8px; padding: 0 8px; border: 0; border-radius: 16px; background: none; color: var(--ink); font: inherit; font-size: 84px; font-weight: 650; cursor: pointer; }
.figure:disabled { cursor: default; }
.figure:focus-visible { outline: 2px solid var(--focus); }
.under { display: grid; }
.under > * { grid-area: 1 / 1; }
.said { display: grid; align-content: start; gap: 10px; }
.difference { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; line-height: 1.35; text-wrap: balance; }
.recent { display: flex; flex-wrap: wrap; gap: 2px 8px; color: var(--muted); font-size: var(--fs-sm); }
.recent b { color: var(--ink); font-weight: 650; }
.syncing { position: absolute; top: 100%; left: 0; margin-top: 6px; color: var(--muted); font-size: var(--fs-xs); }
/* 先收起一层再亮出另一层，两层字不叠着。 */
.said, .ask { opacity: 0; transition: opacity 320ms var(--ease-leave); }
.ask { display: grid; align-content: start; justify-items: start; gap: 12px; transition-duration: 160ms; }
.said.is-on { transition-delay: 160ms; }
.is-on { opacity: 1; }
.title { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; }
.why { max-width: 46ch; color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }

@media (max-width: 1080px) { .result { grid-template-columns: minmax(0, 1fr); padding: 18px; } }
@media (max-width: 620px) { .figure { font-size: 64px; } }
</style>

<script setup lang="ts">
/**
 * 身体年龄（/body-age）：睡眠、步数、有氧、力量、最大摄氧量、静息心率六项，按公开研究换算成岁数，加起来就是总差。
 *
 * 每次进来都从头算一遍：数字从实际年龄滚到估算年龄，停稳了再一项一项灌满竖条，那一行的钟面同时往回拨。
 * 一整张卡：左边是估算的滚轮数字，小数点就是拉杆的转轴；旁边的夜光表从实际年龄往回划，停下来正好指着这个数。竖条从实际年龄一项一段走到估算年龄，
 * 每一段连到右边自己那一行（AgeFlow），点开能拖着看。空心圈是实际，实心点是估算，和竖条两头的记号一致。
 * 第一份结果先不揭晓，点了才滚；手动重算完自动滚。血检年龄是下面另一条，两个数不合并。
 */
import { computed, nextTick, onActivated, onDeactivated, onMounted, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeSettings } from '../types/bodyAge';
import AgeLever from '../components/bodyAge/AgeLever.vue';
import AgeReels from '../components/bodyAge/AgeReels.vue';
import AboutButton from '../components/bodyAge/AboutButton.vue';
import BloodCard from '../components/bodyAge/BloodCard.vue';
import FactorDetail from '../components/bodyAge/FactorDetail.vue';
import AgeFlow from '../components/bodyAge/AgeFlow.vue';
import RecalcDialog from '../components/bodyAge/RecalcDialog.vue';
import AgeClock from '../components/bodyAge/AgeClock.vue';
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
import { afterMotion } from '../lib/motion/budget';
import { lessMotion } from '../lib/motion/lessMotion';
import { useSyncController } from '../composables/useSyncController';
import { useSectionTour } from '../composables/useTour';
import { toUserMessage } from '../lib/bridge';

defineOptions({ name: 'BodyAge' });
const t = useBodyAgeText();
const { overview, report, error, load, saveSettings, saveBlood, removeBlood } = useBodyAge();
const { canIncrementalSync, runSync } = useSyncController();
useSectionTour('bodyAge');

const ready = computed(() => report.value?.status === 'ready');
const ages = computed(() => shownAges(report.value));
const age = computed(() => ages.value?.estimated ?? null);
const years = computed(() => shownYears(report.value));
const total = computed(() => ages.value?.difference ?? 0);
const verdict = computed(() => (total.value < 0 ? t.value.younger(plainYears(total.value)) : total.value > 0 ? t.value.older(plainYears(total.value)) : t.value.same));
const unit = computed(() => splitUnit(t.value.ageValue));

const picked = ref<{ factor: AgeFactor; origin: HTMLElement } | null>(null);
const detail = computed(() => report.value?.factors.find((one) => one.factor === picked.value?.factor) ?? null);

const onMoving = (on: boolean) => { moving.value = on; };
/** 这次进来还没开始滚：数字停在实际年龄，竖条、横条、钟面都空着。 */
const waiting = ref(false);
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
const settled = computed(() => ready.value && !moving.value && !busy.value && !waiting.value && state.value !== 'first');

const rest = () => wheels.value?.still(state.value === 'first' ? null : waiting.value ? ages.value?.actual ?? null : age.value);
const play = async (power = 0) => {
  if (age.value === null || !report.value) return;
  const landing = wheels.value?.play(age.value, power);
  waiting.value = false;
  await landing;
  if (report.value) markPlayed(report.value);
};
const pull = (power: number) => { if (!busy.value) void play(power); };
const roll = () => { if (!busy.value && age.value !== null && !wheels.value?.skip()) void play(); };
/** 这次进来的重放：先摆回起点，等页面展开完再滚。读数晚到的，读到了再开始。 */
let owed = false;
let away = false;
const arrive = async () => {
  away = false;
  owed = !lessMotion();
  await replay();
};
const replay = async () => {
  if (owed && state.value && state.value !== 'first' && !busy.value) {
    owed = false;
    waiting.value = true;
    await nextTick();
    await rest();
    afterMotion(() => { if (!away && waiting.value) void play(); });
  } else if (!waiting.value) await rest();
};
onMounted(() => { void arrive(); });
onActivated(() => { if (away) void arrive(); });
onDeactivated(() => { away = true; });
watch(report, async (next, before) => {
  if (busy.value || (before && next && before.estimatedAge === next.estimatedAge && before.status === next.status && moving.value)) return;
  await nextTick();
  void replay();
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
          <h2 id="estimate-title">{{ t.estimated }}</h2>
          <!-- 数字上点一下也能滚；键盘和读屏走拉杆那颗按钮。 -->
          <div class="figure" role="group" :aria-label="age === null || sealed ? t.ageAriaEmpty : t.ageAria(age)" @click="roll">
            <small v-if="unit[0] && !sealed && age !== null">{{ unit[0] }}</small><AgeReels ref="wheels" @moving="onMoving"><template #point="{ comma }"><AgeLever :label="t.replay" :comma="comma" :disabled="busy" @pull="pull" /></template></AgeReels><small v-if="unit[1] && !sealed && age !== null">{{ unit[1] }}</small>
          </div>
          <div v-if="ready" class="top">
            <p v-if="ages" :class="['said', { 'is-on': !sealed }]" :aria-hidden="sealed" role="img" :aria-label="`${t.actualAge(ageText(ages.actual))} · ${verdict}`"><AgeClock :years="total" :start="ageText(ages.actual)" :size="224" :swept="settled" :ms="SEGMENT_GAP_MS * years.size + 500" /></p>
            <div :class="['ask', { 'is-on': sealed }]" :inert="!sealed"><p class="title">{{ t.revealFirst }}</p><button type="button" class="button button-primary" @click="roll">{{ t.reveal }}</button></div>
          </div>
          <div v-if="!ready" class="ask is-on">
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
small { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; }

.result { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 20px 60px; align-items: center; padding: 18px 22px 22px 30px; }
/* 数字和表上下对齐在一条线上，表外面那圈留给起点的数。 */
.side { position: relative; display: grid; grid-template-columns: auto auto; gap: 0 26px; align-items: center; justify-content: center; }
.side > h2 { grid-column: 1; margin-bottom: -44px; }
/* 还算不出来时旁边没有表盘，标题上移的那一截没有空处可让，会被数字格盖住。 */
.side:not(:has(> .top)) > h2 { margin-bottom: 0; }
.side > .figure { grid-area: 2 / 1; }
.side > .top { grid-area: 2 / 2; }
.side > .ask { grid-column: 1 / -1; padding-top: 18px; }
.said { padding: 30px 52px 30px 0; }
.figure { display: inline-flex; align-items: baseline; gap: 8px; margin: 0 -8px; padding: 0 8px; color: var(--ink); font-size: 104px; font-weight: 700; line-height: 1; cursor: pointer; }
.top { display: grid; align-items: center; }
.top > * { grid-area: 1 / 1; }
.syncing { position: absolute; top: 100%; left: 0; margin-top: 6px; color: var(--muted); font-size: var(--fs-xs); }
/* 先收起一层再亮出另一层，两层字不叠着。 */
.said, .ask { opacity: 0; transition: opacity 320ms var(--ease-leave); }
.ask { display: grid; align-content: start; justify-items: start; gap: 12px; transition-duration: 160ms; }
.said.is-on { transition-delay: 160ms; }
.is-on { opacity: 1; }
.title { color: var(--ink); font-size: var(--fs-2xl); font-weight: 650; }

@media (max-width: 1080px) { .result { grid-template-columns: minmax(0, 1fr); padding: 18px; } }
@media (max-width: 720px) { .side { grid-template-columns: auto; gap: 8px; justify-items: center; } .said { padding-left: 52px; } .side > h2 { justify-self: start; margin: 0; } .side > .figure, .side > .top { grid-area: auto; } }
@media (max-width: 480px) { .figure { font-size: 72px; } }
</style>

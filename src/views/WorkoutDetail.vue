<script setup lang="ts">
/* 运动详情：整页就是台前调度（2026-11-13）。最上面一行是运动名和作用于整条运动的按钮（纠正类型、在本机隐藏、问 AI），
 * 下面舞台中间 1–3 张卡（默认「概要」卡在上、两张在下），其余卡斜排在左侧栏，点一下换上舞台；能组合、拆开、无级调大小、
 * 全屏、隐藏，按运动大类记住布局；「全部卡片」退回老版两栏（components/workout/stage/）。
 *
 * 数据和动作在 composables/useWorkoutDetail.ts，显示计算在 useWorkoutPresentation.ts，力量训练的联动在
 * useStrengthDetail.ts，轨迹几何和图表配置在 lib/workoutRoute.ts、lib/workoutCharts.ts，各张卡在 components/workout/。
 * 有哪些卡由这里按数据决定：没有数据的卡直接不出现，不放空卡。 */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { workoutToolsMessages } from '../components/WorkoutTools.i18n';
import EmptyState from '../components/EmptyState.vue';
import ArtTile from '../components/art/ArtTile.vue';
import Icon from '../components/Icon.vue';
import WorkoutMoreMenu from '../components/workout/WorkoutMoreMenu.vue';
import InsightCard from '../components/InsightCard.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import StageShell from '../components/workout/stage/StageShell.vue';
import WorkoutChartCard from '../components/workout/WorkoutChartCard.vue';
import WorkoutClimbsCard from '../components/workout/WorkoutClimbsCard.vue';
import WorkoutDecodedCard from '../components/workout/WorkoutDecodedCard.vue';
import WorkoutExportCard from '../components/workout/WorkoutExportCard.vue';
import WorkoutHero from '../components/workout/WorkoutHero.vue';
import WorkoutHrZonesCard from '../components/workout/WorkoutHrZonesCard.vue';
import WorkoutSwimCard from '../components/workout/WorkoutSwimCard.vue';
import WorkoutSegmentsCard from '../components/workout/WorkoutSegmentsCard.vue';
import WorkoutCourseCard from '../components/workout/WorkoutCourseCard.vue';
import { useCourseHistory } from '../composables/useCourseHistory';
import WorkoutHrRecovery from '../components/workout/WorkoutHrRecovery.vue';
import WorkoutRouteCard from '../components/workout/WorkoutRouteCard.vue';
import WorkoutSeriesStatusCard from '../components/workout/WorkoutSeriesStatusCard.vue';
import WorkoutStrengthCard from '../components/workout/WorkoutStrengthCard.vue';
import WorkoutStrengthMapCard from '../components/workout/WorkoutStrengthMapCard.vue';
import WorkoutFeelCard from '../components/workout/WorkoutFeelCard.vue';
import WorkoutProvenanceCard from '../components/workout/WorkoutProvenanceCard.vue';
import WorkoutTrimDialog from '../components/workout/WorkoutTrimDialog.vue';
import WorkoutCompareBar from '../components/workout/WorkoutCompareBar.vue';
import FoldTransition from '../components/FoldTransition.vue';
import { trimMessages } from '../components/workout/trim.i18n';
import { useWorkoutOverlay } from '../composables/useWorkoutOverlay';
import AskAiButton from '../components/ask/AskAiButton.vue';
import { CARD_GLYPHS, WORKOUT_CARDS, type StageCard } from '../components/workout/workoutCards';
import { stageMessages } from '../components/workout/stage/stage.i18n';
import { workoutLabel } from '../lib/labels';
import { sportArt } from '../lib/sportArt';
import { workoutTitle } from '../lib/workouts';
import { formatDate, formatTime } from '../lib/format';
import { detailNotFetched, expectsRoute } from '../lib/workoutGps';
import { sportClass } from '../lib/stage/prefs';
import { useWorkoutDetail } from '../composables/useWorkoutDetail';
import { useWorkoutFitCorrection } from '../composables/useWorkoutFitCorrection';
import { useWorkoutTrim } from '../composables/useWorkoutTrim';
import { useWorkoutPresentation } from '../composables/useWorkoutPresentation';
import { useStrengthDetail } from '../composables/useStrengthDetail';
import type { StrengthWorkoutDetail } from '../types';
import { isTauri } from '../composables/useTauriApi';
import { useMessages } from '../i18n';
import { holdInPlace } from '../lib/motion/holdInPlace';
import { useRecordZoomOut } from '../composables/useRecordFocus';
import { clearWorkoutFocusSpan } from '../composables/useWorkoutFocusSpan';
import { isFixedAxisKey } from '../lib/chartAxisMode';
import { localDay } from '../lib/album/album';
import { workoutDetailMessages as messages } from './WorkoutDetail.i18n';

defineOptions({ name: 'WorkoutDetail' });
const router = useRouter();
const tools = useMessages(workoutToolsMessages);
const stageText = useMessages(stageMessages);

const t = useMessages(messages);
const route = useRoute();
const workoutId = computed(() => String(route.params.workoutId || ''));

const {
  workout, series, device, loading, error, actionError, exportedNote, activeFormat, exportBusy, displayType,
  insight, insightLoading, insightError, seriesError,
  typeOverrideBusy, typeOverrideChoices, changeWorkoutOverride,
  loadDetail, exportRecord, saveSplitsCsv,
} = useWorkoutDetail(workoutId);
/* reactive 包一层：模板里不用写 .value，状态（刚才那句提示）跟着卡走。 */
const fit = reactive(useWorkoutFitCorrection(workoutId));
const trim = reactive(useWorkoutTrim(workoutId));
const trimText = useMessages(trimMessages);
const trimOrigin = ref<HTMLElement | null>(null);
const showTrim = (origin: HTMLElement) => { trimOrigin.value = origin; trim.show(); };
/* 列表缩放的第四档：Ctrl + 滚轮往外退回运动列表的日档、停在这一次上（lib/album/recordZoom.ts）。 */
useRecordZoomOut({ kind: 'workouts', listName: 'WorkoutList', listPath: '/workouts', id: () => workoutId.value, day: () => (workout.value ? localDay(workout.value.start_time) : null) });

const {
  durationMinutes, formatClock, workoutArt, deviceName, deviceImage, deviceKind,
  heroMetrics, routeCanvas, chartCards, hrZones, decodedMetrics, syncBadge, slope,
  rhythmModel, askSignal, driftTip,
} = useWorkoutPresentation(workout, series, device, displayType);
watch(workoutId, () => clearWorkoutFocusSpan());
onBeforeUnmount(() => clearWorkoutFocusSpan());
/* 海拔的出处说明挂在「累计爬升」那格的悬停提示上，不在页面里再占一行小字。 */
const hasAltitude = computed(() => Boolean(series.value?.samples.some(sample => sample.altitude_m != null) || series.value?.summary.elevation_gain_m != null || workout.value?.elevation_gain_m != null));
/* 爬升卡顶上的起伏概览：最低 / 最高取逐点海拔（和海拔图的统计同一份），累计上升 / 下降取记录汇总。 */
const relief = computed(() => {
  let low = Infinity;
  let high = -Infinity;
  for (const { altitude_m: height } of series.value?.samples ?? []) {
    if (height == null || !Number.isFinite(height) || height < -500 || height > 10_000) continue;
    low = Math.min(low, height);
    high = Math.max(high, height);
  }
  const gain = workout.value?.elevation_gain_m ?? series.value?.summary.elevation_gain_m ?? null;
  const loss = workout.value?.elevation_loss_m ?? series.value?.summary.elevation_loss_m ?? null;
  return { min: Number.isFinite(low) ? low : null, max: Number.isFinite(high) ? high : null, gain, loss };
});
/* 没有距离的运动（力量训练、瑜伽……）和室内运动本来就没有 GPS：不放「没有轨迹」那张提示，页脚也不提轨迹（2026-11-13）。 */
const routeExpected = computed(() => !!routeCanvas.value || expectsRoute(displayType.value, workout.value?.distance_meters));
/** 云端来的运动（有 Zepp 来源、不是导入的）才能把 RPE、备注写回 Zepp。 */
const zeppWritable = computed(() => !!workout.value?.zepp_source && workout.value?.type_source !== 'imported');
const desktop = isTauri();
const sportName = computed(() => (workout.value ? workoutTitle(workout.value) || workoutLabel(displayType.value) : ''));

/* 力量训练：逐组明细和肌肉人形两张卡共用一份联动状态。 */
const NO_STRENGTH: StrengthWorkoutDetail = { total_sets: 0, total_reps: 0, sets: [], exercise_groups: [] };
/* 「更多指标」只剩一两项（游泳、羽毛球常常只有最大心率）就不单独成卡，并进概要卡；概要里已经有的不重复。 */
const extraMetrics = computed(() => decodedMetrics.value.filter((metric) => metric.value !== t.value.notProvided && metric.value !== '—'
  && !heroMetrics.value.some((hero) => hero.icon === metric.icon && hero.role === metric.role && hero.tone === metric.tone)));
const hasDecoded = computed(() => extraMetrics.value.length > 2 || Object.keys(workout.value?.cloud_summary?.personal_records ?? {}).length > 0);
const summaryMetrics = computed(() => (hasDecoded.value ? heroMetrics.value : [...heroMetrics.value, ...extraMetrics.value.map((metric) => {
  const [, value, unit] = /^(.*\S)\s+(\D+)$/.exec(metric.value) ?? [null, metric.value, undefined];
  return { ...metric, value: value!, unit };
})]));
const strength = computed(() => series.value?.strength ?? NO_STRENGTH);
const strengthDetail = useStrengthDetail(strength);

/* 同一课程的历次：带课程名的运动才去读；两次起才出卡。 */
const courseSessions = useCourseHistory(workoutId, workout);
const overlayCtl = useWorkoutOverlay({ workoutId, workout, series, insight, courseSessions });
/** 「⋯」里重取、换 .fit、裁剪之后的那句话，写在页头底下。 */
const actionNote = computed(() => {
  const bad = fit.error ?? (trim.open ? null : trim.error);
  if (bad) return { bad: true, text: bad };
  const text = fit.note ?? trim.note;
  return text ? { bad: false, text } : null;
});
const axisKeys = computed(() => chartCards.value.map((card) => card.key).filter(isFixedAxisKey));
const openCompare = (targetId: string) => { overlayCtl.selectPeer(targetId); };
const charts = computed(() => new Map(chartCards.value.map((card) => [`chart-${card.key}`, card])));
const stageCards = computed<StageCard[]>(() => {
  const names = stageText.value.cards;
  const on = new Map<string, Omit<StageCard, 'id'>>();
  const put = (id: string, title: string, glyph = CARD_GLYPHS[id], rigid = false) => on.set(id, { title, icon: glyph.icon, tone: glyph.tone, ...(rigid ? { rigid } : {}) });
  put('summary', names.summary, { ...CARD_GLYPHS.summary, icon: workoutArt.value });
  if (insightLoading.value || insightError.value || insight.value?.supported) put('insight', names.insight);
  /* 分段：公里分段、间歇段、两圈以上的计圈，有一种就出（泳池的趟在游泳卡里）。快段与恢复已并入心率卡。 */
  const laps = series.value?.laps ?? [];
  if ((series.value?.splits.length ?? 0) > 0 || laps.some((lap) => lap.stats?.kind) || laps.filter((lap) => !lap.stats?.kind && !lap.pool).length > 1) put('segments', names.segments);
  if (courseSessions.value.length > 1) put('course', names.course);
  if (series.value?.strength) {
    put('strength-sets', names['strength-sets']);
    if (strengthDetail.hasMap.value) put('strength-map', names['strength-map']);
  }
  if (workout.value?.swim || series.value?.laps.some((lap) => lap.pool)) put('swim', names.swim);
  if (routeExpected.value) put('route', names.route, { ...CARD_GLYPHS.route, icon: workoutArt.value === 'outdoor-cycling' ? 'outdoor-cycling' : 'outdoor-run' }, !routeCanvas.value);
  if (series.value?.climbs) put('climbs', names.climbs);
  for (const [id, card] of charts.value) put(id, card.title, { icon: card.icon, tone: card.tone });
  /* 心率卡只保留纯生理心率（曲线 + 间歇快段与恢复 + 区间 + 结束后回落）；「你的感受」拆回独立卡片，避免心率卡拖得又长又空。 */
  const heartCard = charts.value.has('chart-heart');
  if (hrZones.value && !heartCard) put('hr-zones', names['hr-zones']);
  if (seriesError.value || !chartCards.value.length) put('series-status', names['series-status']);
  if (hasDecoded.value) put('decoded', names.decoded);
  for (const id of ['export', 'feel', 'provenance'] as const) put(id, names[id]);
  return WORKOUT_CARDS.filter((id) => on.has(id)).map((id) => ({ id, ...on.get(id)! }));
});
const sport = computed(() => sportClass(displayType.value, !!series.value?.strength));

</script>

<template>
  <section class="page workout-page" aria-labelledby="workout-detail-title">
    <!-- 骨架换成内容时交叉淡化（从卡展开进来时，换的那一下等形变放完）。 -->
    <Transition name="skeleton-out" @before-leave="holdInPlace">
      <div v-if="loading" class="detail-loading" aria-live="polite"><SkeletonBlock height="118px" /><SkeletonBlock height="280px" /></div>
    </Transition>
    <template v-if="!loading">
    <EmptyState v-if="error" tone="error" :title="t.loadFailedTitle" :message="error"><button class="button button-secondary" type="button" @click="loadDetail">{{ t.retry }}</button></EmptyState>
    <EmptyState v-else-if="!workout" :title="t.notFoundTitle" :message="t.notFoundMessage" />

    <template v-else>
      <StageShell :cards="stageCards" :sport="sport">
        <template #title>
          <div class="detail-title">
            <ArtTile :name="sportArt(displayType, sportName)" :size="60" />
            <div class="detail-name">
              <h1 id="workout-detail-title">{{ sportName }}</h1>
              <p class="detail-time"><Icon name="clock" :size="14" />{{ formatDate(workout.start_time, 'dated') }} {{ formatTime(workout.start_time) }} · {{ formatClock(durationMinutes) }}<span v-if="workout.local_trim" class="trim-badge">{{ trimText.badge }}</span><span v-if="workout.cloud_summary?.course_title" class="trim-badge course-badge" :title="t.courseBadge">{{ workout.cloud_summary.course_title }}</span></p>
            </div>
          </div>
        </template>
        <!-- 整页只有两枚按钮：问 AI（从概要卡长出去），其余动作都在「⋯」里。 -->
        <template #actions="{ reset }">
          <AskAiButton :workout="{ id: workout.workout_id, label: sportName }" :signal="askSignal" :label="sportName" card=".workout-hero" />
          <WorkoutMoreMenu
            :workout="workout" :sport="workoutLabel(displayType)" :type-items="typeOverrideChoices" :type-busy="typeOverrideBusy" :axis-keys="axisKeys"
            :peers="overlayCtl.peers.value" :active-peer-id="overlayCtl.activePeerId.value" :replaced="!!fit.override" :busy="fit.busy || trim.busy" :trimmable="(series?.samples.length ?? 0) > 1"
            @type="changeWorkoutOverride" @compare="overlayCtl.selectPeer" @reset="reset" @refetch="fit.refetch" @replace-fit="fit.replace" @restore-fit="fit.restore"
            @trim="showTrim" @undo-trim="trim.undo" @changed="hidden => hidden ? router.push('/workouts') : loadDetail()"
          />
        </template>
        <template #banner>
          <FoldTransition>
            <div v-if="actionNote" role="status"><p :class="['more-status', { bad: actionNote.bad }]"><Icon :name="actionNote.bad ? 'warning' : 'circle-check'" :size="14" />{{ actionNote.text }}</p></div>
          </FoldTransition>
          <FoldTransition>
            <WorkoutCompareBar
              v-if="overlayCtl.activePeerId.value"
              class="detail-compare-bar"
              :primary="workout"
              :peer="overlayCtl.peerWorkout.value"
              :peers="overlayCtl.peers.value"
              :overlay="overlayCtl.overlay.value"
              :loading="overlayCtl.loading.value"
              :load-failed="overlayCtl.loadFailed.value"
              @select="overlayCtl.selectPeer"
              @close="overlayCtl.selectPeer(null)"
            />
          </FoldTransition>
        </template>

        <template #summary>
          <WorkoutHero
            :workout="workout"
            :display-type="displayType"
            :device-name="deviceName"
            :device-image="deviceImage"
            :device-kind="deviceKind"
            :metrics="summaryMetrics"
            :altitude-note="hasAltitude ? tools.altitudeHint : undefined"
          />
        </template>

        <!-- 不支持这类运动的洞察时整张不出现：一张只会说「暂不支持」的卡片除了占地方和让人困惑之外没有别的作用。 -->
        <template #insight><InsightCard :insight="insight" :loading="insightLoading" :error="insightError" @compare="openCompare" /></template>
        <template #strength-sets><WorkoutStrengthCard v-if="series?.strength" :strength="series.strength" :detail="strengthDetail" /></template>
        <template #strength-map><WorkoutStrengthMapCard :detail="strengthDetail" /></template>
        <template #segments><WorkoutSegmentsCard :splits="series?.splits ?? []" :laps="series?.laps ?? []" :intervals="series?.intervals ?? null" /></template>
        <template #course><WorkoutCourseCard :sessions="courseSessions" :workout-id="workoutId" @compare="openCompare" /></template>
        <template #swim><WorkoutSwimCard :swim="workout.swim ?? null" :laps="series?.laps ?? []" /></template>
        <template #route><WorkoutRouteCard :canvas="routeCanvas" :not-fetched="detailNotFetched(series?.detail_status)" :refetchable="desktop && zeppWritable" :fit="fit" @refetch="fit.refetch" /></template>
        <template #climbs><WorkoutClimbsCard v-if="series?.climbs" :climbs="series.climbs" :cycling="workoutArt === 'outdoor-cycling'" :relief="relief" :slope="slope" /></template>
        <template v-for="[id, card] in charts" #[id]>
          <WorkoutChartCard
            v-if="id === 'chart-heart'"
            v-slot="{ compact }"
            :card="card"
            :rhythm="rhythmModel"
            :drift-tip="driftTip"
            :signal="askSignal"
            :workout-id="workoutId"
            :overlay-option="overlayCtl.overlayOptionFor(card.key)"
          ><WorkoutHrRecovery v-if="workout.heart_rate_recovery?.after.length" in-tail :compact="compact" :recovery="workout.heart_rate_recovery" /></WorkoutChartCard>
          <WorkoutChartCard
            v-else
            :card="card"
            :overlay-option="overlayCtl.overlayOptionFor(card.key)"
          />
        </template>
        <template #hr-zones><WorkoutHrZonesCard v-if="hrZones" :zones="hrZones" :recovery="workout?.heart_rate_recovery" /></template>
        <template #series-status><WorkoutSeriesStatusCard :error="seriesError" @retry="loadDetail" /></template>
        <template #decoded><WorkoutDecodedCard :decoded="decodedMetrics" :records="workout.cloud_summary?.personal_records" /></template>
        <template #export>
          <WorkoutExportCard
            v-model:format="activeFormat"
            :export-busy="exportBusy"
            :exported-note="exportedNote"
            :action-error="actionError"
            :has-splits="Boolean((series?.splits.length ?? 0) > 0 || (series?.laps.length ?? 0) > 0)"
            :has-intervals="Boolean(series?.laps.some((lap) => lap.stats?.kind))"
            @export="exportRecord"
            @save-splits-csv="saveSplitsCsv"
          />
        </template>
        <template #feel><WorkoutFeelCard :workout-id="workoutId" :memo="workout.memo" :writable="zeppWritable" /></template>
        <template #provenance>
          <WorkoutProvenanceCard :workout="workout" :device-name="deviceName" :sync-badge="syncBadge" :fit="fit" @choose-sets="fit.chooseSets" />
        </template>
      </StageShell>
      <WorkoutTrimDialog v-if="trim.open && series" :start="workout.start_time" :end="workout.end_time" :samples="series.samples" :busy="trim.busy" :error="trim.error" :origin="trimOrigin" @close="trim.close" @confirm="trim.trim" />
    </template>
    </template>
  </section>
</template>

<style scoped>
.workout-page { width: 100%; display: grid; gap: 16px; align-content: start; }
.detail-loading { display: grid; gap: 12px; }
.detail-title { display: flex; align-items: center; gap: 12px; min-width: 0; }
.detail-name { min-width: 0; }
.detail-name h1 { margin: 0; overflow: hidden; color: var(--ink); font-size: clamp(22px, 2.4vw, 32px); line-height: 1.15; letter-spacing: -.03em; text-overflow: ellipsis; white-space: nowrap; }
.detail-time { display: inline-flex; align-items: center; gap: 6px; margin: 4px 0 0; color: var(--muted); font-size: var(--fs-sm); }
.course-badge { max-width: 24ch; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.trim-badge { margin-left: 4px; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); font-size: var(--fs-xs); white-space: nowrap; }
.more-status { display: flex; align-items: center; gap: 6px; margin: 0; padding-bottom: 10px; color: var(--accent); font-size: var(--fs-sm); }
.more-status.bad { color: var(--danger); }
.detail-compare-bar { margin-bottom: 10px; }
</style>

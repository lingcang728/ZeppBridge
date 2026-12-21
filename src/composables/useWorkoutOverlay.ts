/**
 * 运动详情页原位叠图对照状态：
 * - 自动从近期记录 + 洞察基线 + 同课程记录中筛选同类可比运动（最新在前，最多 6 条）
 * - 支持 URL `?compare=<workoutId>` 直达（运动列表多选 2 条跳进来自动开启）
 * - 按需加载对照运动的详情与采样，生成心率 / 配速两张原位叠加图配置与确定性差异结论
 */
import { computed, ref, watch, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { backend, isDesktop } from '../lib/bridge';
import { cached } from '../lib/readCache';
import { pageQuery } from '../lib/pageQueries';
import { chartPalette, connectChartGroup } from '../lib/echartsSetup';
import { buildDistanceOverlay, buildOverlayChartOption, canCompareWorkouts, type DistanceOverlayResult, type OverlayChartKind } from '../lib/workoutCompare';
import { formatPaceSeconds } from '../lib/metricSeries';
import { distanceUnit, elevationUnitLabel, paceSecondsPerBigUnit, paceUnitLabel, toBigDistance, toElevation } from '../lib/units';
import { workoutTitle } from '../lib/workouts';
import { intlLocale } from '../i18n';
import { useCompareText } from '../components/workout/compare.i18n';
import type { CourseSession, Workout, WorkoutInsight, WorkoutSeries } from '../types';

export interface OverlayPeer {
  workoutId: string;
  startTime: string;
  title: string;
  distanceM: number | null;
  avgHr: number | null;
}

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));

export const useWorkoutOverlay = (opts: {
  workoutId: Ref<string>;
  workout: Ref<Workout | null>;
  series: Ref<WorkoutSeries | null>;
  insight: Ref<WorkoutInsight | null>;
  courseSessions: Ref<CourseSession[]>;
}) => {
  const route = useRoute();
  const router = useRouter();
  const t = useCompareText();

  const recentPool = ref<Workout[]>([]);
  const activePeerId = ref<string | null>(null);
  const peerWorkout = ref<Workout | null>(null);
  const peerSeries = ref<WorkoutSeries | null>(null);
  const loading = ref(false);
  const loadFailed = ref(false);
  let loadSeq = 0;

  const loadRecentPool = async () => {
    if (!isDesktop()) return;
    try {
      const page = await backend.getWorkoutPage(32, 0);
      recentPool.value = page.items;
    } catch {
      recentPool.value = [];
    }
  };

  watch(opts.workoutId, () => {
    if (!recentPool.value.length) void loadRecentPool();
  }, { immediate: true });

  // 合并近期同类运动、洞察基线与同课程历史，去重后按时间倒序取前 6 条。
  const peers = computed<OverlayPeer[]>(() => {
    const current = opts.workout.value;
    if (!current || (current.distance_meters ?? 0) < 500 || (current.moving_seconds ?? 0) < 120) return [];
    const seen = new Map<string, OverlayPeer>();
    const push = (w: Workout) => {
      if (!canCompareWorkouts(current, w) || seen.has(w.workout_id)) return;
      seen.set(w.workout_id, {
        workoutId: w.workout_id,
        startTime: w.start_time,
        title: workoutTitle(w),
        distanceM: w.distance_meters ?? null,
        avgHr: w.avg_hr != null ? Math.round(w.avg_hr) : null,
      });
    };
    for (const item of recentPool.value) push(item);
    for (const base of opts.insight.value?.baseline_included ?? []) {
      if (base.workout_id === current.workout_id || seen.has(base.workout_id)) continue;
      if ((base.distance_meters ?? 0) < 500) continue;
      seen.set(base.workout_id, {
        workoutId: base.workout_id,
        startTime: base.start_time,
        title: workoutTitle(current),
        distanceM: base.distance_meters ?? null,
        avgHr: null,
      });
    }
    for (const cs of opts.courseSessions.value) {
      if (cs.workout_id === current.workout_id || seen.has(cs.workout_id)) continue;
      seen.set(cs.workout_id, {
        workoutId: cs.workout_id,
        startTime: cs.start_time,
        title: current.cloud_summary?.course_title || workoutTitle(current),
        distanceM: null,
        avgHr: null,
      });
    }
    return [...seen.values()]
      .sort((a, b) => b.startTime.localeCompare(a.startTime))
      .slice(0, 6);
  });

  const loadPeer = async (peerId: string | null) => {
    const seq = ++loadSeq;
    if (!peerId || peerId === opts.workoutId.value) {
      peerWorkout.value = null;
      peerSeries.value = null;
      loadFailed.value = false;
      loading.value = false;
      return;
    }
    loading.value = true;
    loadFailed.value = false;
    try {
      const [w, s] = await Promise.all([
        cached(pageQuery.workoutDetail(peerId)),
        cached(pageQuery.workoutSeries(peerId)),
      ]);
      if (seq !== loadSeq) return;
      if (!w) {
        loadFailed.value = true;
        peerWorkout.value = null;
        peerSeries.value = null;
        return;
      }
      peerWorkout.value = w;
      peerSeries.value = s;
      connectChartGroup('workout-compare');
    } catch {
      if (seq !== loadSeq) return;
      loadFailed.value = true;
      peerWorkout.value = null;
      peerSeries.value = null;
    } finally {
      if (seq === loadSeq) loading.value = false;
    }
  };

  // 从路由 ?compare= 同步（比如从运动列表多选 2 条跳进来）；切换运动时清掉旧对照。
  watch(
    () => [opts.workoutId.value, typeof route.query.compare === 'string' ? route.query.compare : null] as const,
    ([id, q]) => {
      const next = q && q !== id ? q : null;
      activePeerId.value = next;
      void loadPeer(next);
    },
    { immediate: true },
  );

  const selectPeer = (peerId: string | null) => {
    const next = peerId && peerId !== opts.workoutId.value ? peerId : null;
    activePeerId.value = next;
    void loadPeer(next);
    // 清理 URL 上的 ?compare，避免关闭后刷新又弹出
    if (!next && route.query.compare) {
      const query = { ...route.query };
      delete query.compare;
      void router.replace({ path: route.path, query });
    }
  };

  const overlay = computed<DistanceOverlayResult | null>(() => {
    if (!activePeerId.value || !opts.workout.value || !peerWorkout.value) return null;
    return buildDistanceOverlay(opts.workout.value, opts.series.value, peerWorkout.value, peerSeries.value, 84);
  });

  const distUnitShort = computed(() => (distanceUnit.value === 'imperial' ? 'mi' : 'km'));
  const formatDistAxis = (meters: number) => toBigDistance(meters).toFixed(1);
  const convertPace = (secPerKm: number) => paceSecondsPerBigUnit(secPerKm) ?? secPerKm;

  const divergenceChartLabel = computed(() => {
    const div = overlay.value?.diff.biggestDivergence;
    if (!div) return null;
    const range = div.startKm === div.endKm ? `${div.startKm}` : `${div.startKm}–${div.endKm}`;
    const sign = div.hrDeltaBpm > 0 ? '+' : '−';
    return t.value.divChartLabel(range, `${sign}${Math.abs(div.hrDeltaBpm)} bpm`);
  });

  const buildOption = (kind: OverlayChartKind) => {
    const ov = overlay.value;
    const wA = opts.workout.value;
    const wB = peerWorkout.value;
    if (!ov || !wA || !wB) return null;
    return buildOverlayChartOption({
      kind,
      overlay: ov,
      palette: chartPalette.value,
      dateA: shortDate(wA.start_time),
      dateB: shortDate(wB.start_time),
      distUnitShort: distUnitShort.value,
      formatDistAxis,
      convertPace,
      formatPace: formatPaceSeconds,
      paceUnit: paceUnitLabel(),
      convertElevation: toElevation,
      elevationUnit: elevationUnitLabel(),
      deltaAhead: t.value.deltaAhead,
      deltaBehind: t.value.deltaBehind,
      divergenceLabel: kind === 'hr' ? divergenceChartLabel.value : null,
    });
  };

  const hrOverlayOption = computed(() => buildOption('hr'));
  const paceOverlayOption = computed(() => buildOption('pace'));
  const altitudeOverlayOption = computed(() => buildOption('altitude'));
  const cadenceOverlayOption = computed(() => buildOption('cadence'));

  const overlayOptionFor = (key: string) => {
    if (key === 'heart') return hrOverlayOption.value;
    if (key === 'pace') return paceOverlayOption.value;
    if (key === 'altitude') return altitudeOverlayOption.value;
    if (key === 'cadence') return cadenceOverlayOption.value;
    return null;
  };

  return {
    peers,
    activePeerId,
    peerWorkout,
    loading,
    loadFailed,
    overlay,
    hrOverlayOption,
    paceOverlayOption,
    altitudeOverlayOption,
    cadenceOverlayOption,
    overlayOptionFor,
    selectPeer,
  };
};

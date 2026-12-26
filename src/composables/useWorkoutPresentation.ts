import { computed, type Ref } from 'vue';
import type { DesignIconName } from '../components/DesignIcon.vue';
import type { GlyphTone } from '../lib/glyphs';
import { useSyncController } from './useSyncController';
import { chartPalette } from '../lib/echartsSetup';
import { resolvedTheme } from './useTheme';
import { hrZoneColor } from '../lib/metricTone';
import { formatDate, formatDistance, formatNumber, formatTime, isFiniteNumber } from '../lib/format';
import { formatPaceSeconds } from '../lib/metricSeries';
import { bodyHeightUnitLabel, elevationUnitLabel, paceAxisLabel, paceMinutesPerBigUnit, paceUnitLabel, speedUnitLabel, toBodyHeight, toElevation, toSpeed } from '../lib/units';
import { deviceImageFor } from '../lib/deviceImages';
import { distanceIsCredible, speedKmhFromPace, workoutTiming } from '../lib/workoutTiming';
import { buildRouteCanvas } from '../lib/workoutRoute';
import { chartStats, lineOption, paceSeconds, sampleSeries, type ChartBand, type ChartDetail, type ChartIntervalBand, type ChartPoint, type ChartSplitBand } from '../lib/workoutCharts';
import { analyzeSteadyDrift, buildFocusTimeSpans, buildRhythmModel, detectCadenceLock, summarizeWorkoutSignal } from '../lib/workoutSignals';
import type { WorkoutFocusSpan } from './useWorkoutFocusSpan';
import { useSegmentsText } from '../components/workout/segments.i18n';
import { useSwimCardText } from '../components/workout/swimCard.i18n';
import { elevationAxis, paceAxis } from '../lib/chartAxis';
import { consistentAverage, paceProfile } from '../lib/paceProfile';
import { slopeShare } from '../lib/elevationProfile';
import type { ShareSegment } from '../components/workout/ShareBar.vue';
import { useMessages } from '../i18n';
import { workoutDetailMessages } from '../views/WorkoutDetail.i18n';
import type { DeviceProfile, WorkoutSeries } from '../types';
import type { WorkoutMetrics } from './useWorkoutDetail';
import { WORKOUT_GLYPH, type WorkoutGlyph } from '../lib/workoutGlyphs';
import { deviceNameText } from '../lib/deviceName';

export interface HeroMetric { label: string; value: string; unit?: string; tone: GlyphTone; icon: DesignIconName; role?: WorkoutGlyph['role'] }

const glyphFields = (glyph: WorkoutGlyph): Pick<HeroMetric, 'tone' | 'icon' | 'role'> => ({
  tone: glyph.tone,
  icon: glyph.icon,
  role: glyph.role,
});
export interface ChartStat { label: string; value: string }

/**
 * 运动详情页上所有「怎么显示」的计算：格式化、指标卡、轨迹图、四张折线图、心率区间、
 * 解析明细。全部从数据推出来，没有副作用。
 */
export const useWorkoutPresentation = (
  workout: Ref<WorkoutMetrics | null>,
  series: Ref<WorkoutSeries | null>,
  device: Ref<DeviceProfile>,
  displayType: Ref<string>,
) => {
  const t = useMessages(workoutDetailMessages);
  const segText = useSegmentsText();
  const swimText = useSwimCardText();
  const { appStatus } = useSyncController();

  const durationMinutes = computed(() => {
    const item = workout.value;
    if (!item) return null;
    if (isFiniteNumber(item.duration_minutes) && item.duration_minutes >= 0) return item.duration_minutes;
    const start = new Date(item.start_time).getTime();
    const end = new Date(item.end_time).getTime();
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? (end - start) / 60_000 : null;
  });

  const formatClock = (minutes?: number | null): string => {
    if (!isFiniteNumber(minutes) || minutes < 0) return t.value.notProvided;
    const totalSeconds = Math.round(minutes * 60);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`;
  };

  /** 入参是每公里分钟；显示时跟随当前距离单位。 */
  const paceClock = (minutesPerKm?: number | null): string => {
    if (!isFiniteNumber(minutesPerKm) || minutesPerKm <= 0) return t.value.notProvided;
    const totalSeconds = Math.round(paceMinutesPerBigUnit(minutesPerKm) * 60);
    return `${Math.floor(totalSeconds / 60)}'${String(totalSeconds % 60).padStart(2, '0')}"`;
  };
  const paceText = (minutes?: number | null): string => {
    const clock = paceClock(minutes);
    return clock === t.value.notProvided ? clock : `${clock} ${paceUnitLabel()}`;
  };
  const numberValue = (value: unknown, digits = 0): string => isFiniteNumber(value)
    ? formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : t.value.notProvided;

  /** 骑行类显示速度：入参同样是每公里分钟，换成当前单位的每小时距离。 */
  const speedText = (minutesPerKm?: number | null): string => {
    const kmh = speedKmhFromPace(minutesPerKm);
    return kmh === null ? t.value.notProvided : `${numberValue(toSpeed(kmh), 1)} ${speedUnitLabel()}`;
  };

  const paceLabel = computed(() => {
    const raw = workout.value?.pace;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (isFiniteNumber(raw)) return paceText(raw);
    return t.value.notProvided;
  });

  /* 只看 key，不看显示名——名字跟着界面语言变，图标不该跟着变。 */
  const cycling = computed(() => /cycl|ride|bike|bmx|spinning/.test(displayType.value.toLowerCase()));
  const swimming = computed(() => /swim/.test(displayType.value.toLowerCase()));
  const workoutArt = computed<DesignIconName>(() => (cycling.value ? 'outdoor-cycling' : 'outdoor-run'));
  const deviceName = computed(() => deviceNameText(device.value) || t.value.deviceNameMissing);
  /* 这张图必须跟着这条记录**实际**是哪台表走。以前硬写死了一张 T-Rex 3。 */
  const deviceImage = computed(() => deviceImageFor(device.value.kind, device.value.image_key));
  const deviceKind = computed(() => device.value.kind || 'unknown');

  /* 判断依据是这条记录**有没有距离**，不是运动类型白名单：室内跑有距离，
     而户外的力量训练没有，按类型列名单迟早会两头都判错。 */
  const timing = computed(() => workout.value && (series.value || workout.value.moving_seconds != null)
    ? workoutTiming(workout.value.start_time, workout.value.end_time, workout.value.distance_meters, series.value?.pauses ?? [], workout.value.moving_seconds)
    : null);
  /* 器械上（固定单车、划船机）表只记下几米，距离不可信时整组距离 / 配速都不出（lib/workoutTiming）。 */
  const hasDistance = computed(() => distanceIsCredible(
    workout.value?.distance_meters,
    timing.value ? (timing.value.movingMinutes > 0 ? timing.value.movingMinutes : timing.value.elapsedMinutes) : durationMinutes.value,
  ));

  /** 整场平均步频 / 步幅：概要卡和解析明细同一个数（手表总结优先，逐点均值兜底）。 */
  const footCadence = computed(() => workout.value?.avg_cadence_spm ?? series.value?.summary.average_cadence ?? null);
  const footStride = computed(() => workout.value?.avg_stride_cm ?? series.value?.summary.average_stride_cm ?? null);
  /** 游泳按每 100 米写配速（入参是每公里分钟）；别的运动返回 null。 */
  const per100 = (minutesPerKm?: number | null): string | null => {
    if (!swimming.value || !isFiniteNumber(minutesPerKm) || minutesPerKm <= 0) return null;
    const seconds = Math.round(minutesPerKm * 6);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} ${swimText.value.per100}`;
  };
  /** 手表给了平均配速就用它，和泳池卡同一个数。 */
  const swimPace = computed(() => {
    const given = workout.value?.swim?.avg_pace_s_per_100m;
    return per100(isFiniteNumber(given) ? given / 6 : timing.value?.movingPace ?? series.value?.summary.average_pace);
  });
  const heroMetrics = computed<HeroMetric[]>(() => {
    const item = workout.value;
    if (!item) return [];
    const summary = series.value?.summary;
    const gain = item.elevation_gain_m ?? summary?.elevation_gain_m;
    /* 平均配速 = 距离 ÷ 运动时间，和 Zepp 的运动总结同一个数。逐点实时配速的均值只在
       算不出时兜底：有的表（GTR 4）实时配速一路偏慢，手表总结会按轨迹距离修正，那份均值不会。 */
    const resolvedPace = paceLabel.value !== t.value.notProvided
      ? paceLabel.value
      : paceText(timing.value?.movingPace ?? summary?.average_pace);
    const hasPauses = Boolean(timing.value && timing.value.pausedMinutes > 0);
    const timingMetrics: HeroMetric[] = hasPauses ? [
      { label: t.value.metricMovingTime, value: formatClock(timing.value!.movingMinutes), ...glyphFields(WORKOUT_GLYPH.time) },
      { label: t.value.metricPausedTime, value: formatClock(timing.value!.pausedMinutes), ...glyphFields(WORKOUT_GLYPH.time) },
    ] : [];
    /* 强度那一组：Zepp 云端不提供组数、次数和重量，这里显示的是它确实给了的负荷指标。 */
    const loadMetrics: HeroMetric[] = [
      { label: t.value.metricTrainingEffect, value: numberValue(item.training_effect, 1), tone: 'training', icon: 'training-load' },
      { label: t.value.metricAnaerobicEffect, value: numberValue(item.anaerobic_training_effect, 1), tone: 'sleep', icon: 'vo2-max' },
      { label: t.value.metricRpe, value: numberValue(item.rpe), tone: 'heart', icon: 'body-activity' },
    ];
    const hr = (label: string, value: unknown, glyph: WorkoutGlyph): HeroMetric => ({
      label, value: numberValue(value), unit: isFiniteNumber(value) ? 'bpm' : undefined, ...glyphFields(glyph),
    });
    if (!hasDistance.value) {
      return [
        { label: t.value.metricDuration, value: formatClock(durationMinutes.value), ...glyphFields(WORKOUT_GLYPH.time) },
        ...timingMetrics,
        hr(t.value.metricAvgHr, item.avg_hr, WORKOUT_GLYPH.hr),
        hr(t.value.metricMaxHr, item.max_hr, WORKOUT_GLYPH.hrMax),
        { label: t.value.metricCalories, value: numberValue(item.calories), unit: isFiniteNumber(item.calories) ? t.value.unitKcal : undefined, tone: 'calories', icon: 'calories' },
        { label: t.value.metricTrainingLoad, value: numberValue(item.training_load), tone: 'training', icon: 'training-load' },
        ...loadMetrics,
      ];
    }
    return [
      { label: t.value.metricDistance, value: formatDistance(item.distance_meters, t.value.notProvided), ...glyphFields(cycling.value ? WORKOUT_GLYPH.distanceRide : swimming.value ? WORKOUT_GLYPH.distanceSwim : WORKOUT_GLYPH.distance) },
      { label: t.value.metricDuration, value: formatClock(durationMinutes.value), ...glyphFields(WORKOUT_GLYPH.time) },
      ...timingMetrics,
      hr(t.value.metricAvgHr, item.avg_hr, WORKOUT_GLYPH.hr),
      ...(cycling.value ? [
        /* 骑行看速度，不看配速（和 Zepp、爬升卡一致）。平均速度 = 距离 ÷ 运动时间。 */
        { label: hasPauses ? t.value.metricMovingSpeed : t.value.metricAvgSpeed, value: speedText(timing.value?.movingPace ?? summary?.average_pace), ...glyphFields(WORKOUT_GLYPH.pace) },
        ...(hasPauses ? [{ label: t.value.metricElapsedSpeed, value: speedText(timing.value!.elapsedPace), ...glyphFields(WORKOUT_GLYPH.pace) } as HeroMetric] : []),
      ] : [
        { label: hasPauses ? t.value.metricMovingPace : t.value.metricAvgPace, value: swimPace.value ?? (hasPauses ? paceText(timing.value!.movingPace) : resolvedPace), ...glyphFields(WORKOUT_GLYPH.pace) },
        ...(hasPauses ? [{ label: t.value.metricElapsedPace, value: per100(timing.value!.elapsedPace) ?? paceText(timing.value!.elapsedPace), ...glyphFields(WORKOUT_GLYPH.pace) } as HeroMetric] : []),
      ]),
      /* 步频、步幅：用手表的运动总结（和 Zepp 首屏同一个数），没有才拿逐点均值；都没有就不占格。步幅跟随公制/英制（cm / in）。 */
      ...(!cycling.value && isFiniteNumber(footCadence.value) ? [{ label: t.value.decodedAvgCadence, value: numberValue(footCadence.value), unit: 'spm', ...glyphFields(WORKOUT_GLYPH.cadence) } as HeroMetric] : []),
      ...(!cycling.value && isFiniteNumber(footStride.value) ? [{ label: t.value.decodedAvgStride, value: numberValue(toBodyHeight(footStride.value)), unit: bodyHeightUnitLabel(), ...glyphFields(WORKOUT_GLYPH.stride) } as HeroMetric] : []),
      { label: t.value.metricAscent, value: isFiniteNumber(gain) ? numberValue(toElevation(gain)) : t.value.notProvided, unit: isFiniteNumber(gain) ? elevationUnitLabel() : undefined, ...glyphFields(WORKOUT_GLYPH.ascent) },
      { label: 'VO₂ Max', value: numberValue(item.vo2max), tone: 'sleep', icon: 'vo2-max' },
      { label: t.value.metricTrainingLoad, value: numberValue(item.training_load), tone: 'training', icon: 'training-load' },
      ...loadMetrics,
    ];
  });

  const routeCanvas = computed(() => buildRouteCanvas(series.value));

  /** 最小 / 平均 / 最大；心率和海拔叫「最低 / 最高」（和 Zepp、概要卡的说法一致）。 */
  const statSummary = (points: ChartPoint[], highLow = false): ChartStat[] | null => {
    const stats = chartStats(points);
    if (!stats) return null;
    const { low, average, high } = stats;
    return [
      { label: highLow ? t.value.statLow : t.value.statMin, value: numberValue(low.v, 0) },
      { label: t.value.statAverage, value: numberValue(average, 0) },
      { label: highLow ? t.value.statHigh : t.value.statMax, value: numberValue(high.v, 0) },
    ];
  };

  /** 坡度分布（爬升卡和大档海拔卡共用）。 */
  // 跑步机上的海拔是气压漂移，按它算坡度只会得出「全是平地」。
  const slope = computed(() => (displayType.value === 'treadmill' ? null : slopeShare(series.value?.samples)));

  /* 图上画的两条要跟着单位换算，采样本身不动：配速的三个统计值走 paceClock，
     它自己会换算——两边都换就成了一次英里、再一次英里。 */
  /** 海拔图纵轴至少撑开 20 米：平路就画成平的（chartAxis.elevationAxis）。 */
  const ALTITUDE_MIN_SPAN_M = 20;
  /** 区间色：全应用同一套（lib/metricTone.ts 的 hrZoneColor），心率区间卡、列表细条、训练状态页都从那里取。 */
  const zoneColorOf = (index: number) => hrZoneColor(index, resolvedTheme.value);
  const chartData = computed(() => {
    const samples = series.value?.samples;
    const heart = sampleSeries(samples, 'heart_rate');
    const pace = sampleSeries(samples, 'pace');
    const altitude = sampleSeries(samples, 'altitude_m');
    const cadence = sampleSeries(samples, 'cadence');
    // 暂停段：配速统计剔掉它们，中大档的配速 / 心率图把它们铺灰。
    const pauses = (series.value?.pauses ?? [])
      .map((pause) => ({ start: Date.parse(pause.start_time), end: Date.parse(pause.end_time) }))
      .filter((pause) => Number.isFinite(pause.start) && Number.isFinite(pause.end) && pause.end > pause.start);
    // 配速：剔除暂停与停顿 / 飘点后的最快、最慢和主体范围；平均 = 距离 ÷ 运动时间（和概要卡同一个数）。
    return { heart, pace, altitude, cadence, pauses, profile: paceProfile(pace, pauses) };
  });
  const cadenceLocks = computed(() => detectCadenceLock(series.value?.samples ?? [], series.value?.pauses ?? []));
  const hasIntervalCourse = computed(() => Boolean(series.value?.intervals?.reps?.length || series.value?.laps?.some((lap) => lap.stats?.kind)));
  const steadyDrift = computed(() => analyzeSteadyDrift(
    series.value?.splits ?? [],
    series.value?.samples ?? [],
    series.value?.pauses ?? [],
    cadenceLocks.value,
    hasIntervalCourse.value,
  ));
  const rhythmModel = computed(() => buildRhythmModel(
    series.value?.splits ?? [],
    series.value?.laps ?? [],
    series.value?.intervals,
    steadyDrift.value?.onsetKm ?? null,
  ));
  const askSignal = computed(() => summarizeWorkoutSignal(
    series.value?.splits ?? [],
    series.value?.intervals,
    steadyDrift.value,
    cadenceLocks.value,
    workout.value?.cloud_summary?.weather,
  ));
  const driftTip = computed(() => (
    steadyDrift.value && steadyDrift.value.onsetKm != null
      ? segText.value.driftOnsetTip(steadyDrift.value.onsetKm, steadyDrift.value.decouplingPct.toFixed(1))
      : null
  ));

  const chartCards = computed(() => {
    const { heart, pace, altitude: rawAltitude, cadence, pauses, profile } = chartData.value;
    const palette = chartPalette.value;
    const altitude = rawAltitude.map((point) => ({ t: point.t, v: toElevation(point.v) }));
    // 配速图画每公里或每英里的秒数，快的朝上。
    const toChart = (minutesPerKm: number) => paceMinutesPerBigUnit(minutesPerKm) * 60;
    const paceChart = pace.map((point) => ({ t: point.t, v: toChart(point.v) }));
    const item = workout.value;
    const summaryAvg = isFiniteNumber(item?.pace) ? item.pace : (timing.value?.movingPace ?? series.value?.summary?.average_pace ?? null);
    const paceAvg = profile ? consistentAverage(profile, summaryAvg) : summaryAvg;
    const paceStats: ChartStat[] | null = profile ? [
      { label: t.value.statFastest, value: paceClock(profile.fastest.v) },
      { label: t.value.statAverage, value: paceClock(paceAvg) },
      { label: t.value.statSlowest, value: paceClock(profile.slowest.v) },
    ] : null;
    const paceRange = profile ? paceAxis(toChart(profile.lo), toChart(profile.hi)) : null;
    const paceExtremes = profile ? [profile.fastest, profile.slowest].map((p) => ({ t: p.t, v: toChart(p.v) })) : undefined;
    // 心率区间（各档都按区间给线着色，中档起加色带）：手表随这条运动下发的上界，没有就不画。
    const zones = [...(workout.value?.hr_zones ?? [])].sort((a, b) => a.index - b.index);
    const bands: ChartBand[] = zones.map((zone, i) => ({ index: zone.index, low: i ? zones[i - 1].upper_bound_bpm : null, high: zone.upper_bound_bpm }));
    const s = palette.series;
    // 心率卡的「各区间时长」：心率区间卡已并进心率卡，段名写上手表下发的边界（Z2 · 141–154）。
    const zoneShare: ShareSegment[] | null = zones.some((zone) => zone.seconds > 0)
      ? zones.map((zone, i) => {
        const low = i ? zones[i - 1].upper_bound_bpm : null;
        const range = low === null ? t.value.hrZoneBelow(zone.upper_bound_bpm) : t.value.hrZoneBetween(low, zone.upper_bound_bpm);
        return { key: `z${zone.index}`, label: `Z${zone.index} · ${range}`, seconds: zone.seconds, color: zoneColorOf(zone.index) };
      })
      : null;
    // 海拔卡头部：累计爬升 / 累计下降（记录汇总，有才列）放在最低 / 平均 / 最高前面，参照 Zepp 海拔页。
    const summary = series.value?.summary;
    const gain = item?.elevation_gain_m ?? summary?.elevation_gain_m;
    const loss = item?.elevation_loss_m ?? summary?.elevation_loss_m;
    const altitudeBase = statSummary(altitude, true);
    const altitudeStats: ChartStat[] | null = altitudeBase ? [
      ...(isFiniteNumber(gain) ? [{ label: t.value.metricAscent, value: numberValue(toElevation(gain)) }] : []),
      ...(isFiniteNumber(loss) ? [{ label: t.value.decodedDescent, value: numberValue(toElevation(loss)) }] : []),
      ...altitudeBase,
    ] : null;
    const intervalBands = ((): ChartIntervalBand[] | undefined => {
      const laps = (series.value?.laps ?? []).filter((lap) => lap.stats?.kind);
      if (!laps.length) return undefined;
      const repByLap = new Map<number, number>();
      const recByLap = new Map<number, number>();
      (series.value?.intervals?.reps ?? []).forEach((rep, idx) => {
        repByLap.set(rep.lap_index, idx);
        if (rep.recovery) recByLap.set(rep.recovery.lap_index, idx);
      });
      const list: ChartIntervalBand[] = [];
      for (const lap of laps) {
        const start = Date.parse(lap.start_time);
        const end = Date.parse(lap.end_time);
        const kind = lap.stats?.kind;
        if (!kind || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        const repIndex = repByLap.get(lap.index);
        const recoveryOf = recByLap.get(lap.index);
        const secs = lap.stats?.moving_ms != null ? lap.stats.moving_ms / 1000 : lap.duration_seconds;
        const paceS = lap.stats?.pace_s_per_km ?? (secs > 0 && lap.distance_m > 0 ? (secs * 1000) / lap.distance_m : null);
        const paceStr = lap.distance_m >= 20 && paceS ? formatPaceSeconds(paceS) : undefined;
        const baseLabel = segText.value.kind[kind];
        list.push({
          lapIndex: lap.index,
          start,
          end,
          kind,
          label: repIndex != null ? `${baseLabel} #${repIndex + 1}` : baseLabel,
          pace: paceStr,
          repIndex,
          recoveryOf,
        });
      }
      return list.length ? list : undefined;
    })();
    const splitBands: ChartSplitBand[] | undefined = (series.value?.splits ?? []).length
      ? (series.value?.splits ?? [])
        .map((split) => {
          const start = Date.parse(split.start_time);
          const end = Date.parse(split.end_time);
          const moving = split.moving_seconds ?? split.duration_seconds;
          const paceS = split.pace_min_per_km != null ? split.pace_min_per_km * 60 : moving > 0 && split.distance_m > 0 ? (moving * 1000) / split.distance_m : null;
          return {
            label: segText.value.kmIndex(split.index),
            start,
            end,
            pace: paceS ? formatPaceSeconds(paceS) : undefined,
          };
        })
        .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start)
      : undefined;
    const driftOnset = steadyDrift.value && steadyDrift.value.onsetKm != null && steadyDrift.value.onsetTimeMs != null
      ? { km: steadyDrift.value.onsetKm, timeMs: steadyDrift.value.onsetTimeMs, label: segText.value.driftMarker(steadyDrift.value.onsetKm) }
      : null;
    const locks = cadenceLocks.value.length ? cadenceLocks.value : undefined;
    const pauseClock = (secs: number) => {
      const whole = Math.round(secs);
      return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
    };
    const pauseBands = pauses.length
      ? pauses.map((p) => ({ start: p.start, end: p.end, label: segText.value.pauseHint(pauseClock((p.end - p.start) / 1000)) }))
      : undefined;
    // 统一整场时间轴边界，保证 ECharts connect 跨图同步竖线完全对齐。
    const allTimes = [heart, paceChart, altitude, cadence].flatMap((list) => (list.length ? [list[0]!.t, list[list.length - 1]!.t] : []));
    const timeBounds = allTimes.length >= 2 ? { min: Math.min(...allTimes), max: Math.max(...allTimes) } : null;
    const focusSpans: WorkoutFocusSpan[] = buildFocusTimeSpans(
      series.value?.splits ?? [],
      series.value?.laps ?? [],
      series.value?.intervals,
    );
    return [
      { key: 'heart', title: t.value.chartHeart, unit: 'bpm', option: lineOption(heart, { color: s.heart, unit: 'bpm', palette, intervals: intervalBands, splits: splitBands, pauses: pauseBands, cadenceLocks: locks, cadenceLockLabel: segText.value.cadenceLockHint, timeBounds }), detail: { color: s.heart, palette, bands, zoneColor: zoneColorOf, pauses, intervalBands, driftOnset, cadenceLocks: locks } as ChartDetail, stats: statSummary(heart, true), zoneShare, focusSpans, icon: 'heart-rate' as DesignIconName, tone: 'heart' as GlyphTone },
      { key: 'pace', title: t.value.chartPace, unit: paceAxisLabel(), option: lineOption(paceChart, { color: s.pace, unit: paceAxisLabel(), palette, inverse: true, format: paceSeconds, axis: paceRange, average: isFiniteNumber(paceAvg) ? toChart(paceAvg) : null, highlights: paceExtremes, intervals: intervalBands, splits: splitBands, pauses: pauseBands, timeBounds }), detail: { color: s.pace, palette, format: paceSeconds, pauses, extremes: paceExtremes } as ChartDetail, stats: paceStats, focusSpans, icon: WORKOUT_GLYPH.pace.icon, tone: WORKOUT_GLYPH.pace.tone },
      { key: 'altitude', title: t.value.chartAltitude, unit: elevationUnitLabel(), option: lineOption(altitude, { color: s.altitude, unit: elevationUnitLabel(), palette, axis: elevationAxis(altitude.map((p) => p.v), toElevation(ALTITUDE_MIN_SPAN_M)), intervals: intervalBands, splits: splitBands, pauses: pauseBands, timeBounds }), detail: { color: s.altitude, palette, pauses } as ChartDetail, stats: altitudeStats, slope: slope.value, focusSpans, icon: 'health-watch' as DesignIconName, tone: 'altitude' as GlyphTone },
      { key: 'cadence', title: t.value.chartCadence, unit: 'spm', option: lineOption(cadence, { color: s.cadence, unit: 'spm', palette, intervals: intervalBands, splits: splitBands, pauses: pauseBands, timeBounds }), detail: { color: s.cadence, palette, pauses } as ChartDetail, stats: statSummary(cadence), focusSpans, icon: 'steps' as DesignIconName, tone: 'activity' as GlyphTone },
    ].filter((card): card is typeof card & { option: NonNullable<typeof card.option> } => card.option !== null);
  });

  /* 手表自己划的心率区间分布：边界是云端随这条运动一起下发的（heart_range），不是我们切的。 */
  const hrZones = computed(() => {
    const zones = [...(workout.value?.hr_zones ?? [])].sort((a, b) => a.index - b.index);
    const total = zones.reduce((sum, zone) => sum + zone.seconds, 0);
    if (!zones.length || total <= 0) return null;
    return {
      totalLabel: formatClock(total / 60),
      rows: zones.map((zone, position) => {
        const low = position === 0 ? null : zones[position - 1].upper_bound_bpm;
        const percent = (zone.seconds / total) * 100;
        return {
          index: zone.index,
          range: low === null ? t.value.hrZoneBelow(zone.upper_bound_bpm) : t.value.hrZoneBetween(low, zone.upper_bound_bpm),
          duration: formatClock(zone.seconds / 60),
          percent,
          percentLabel: t.value.hrZoneShare(percent.toFixed(1)),
        };
      }),
    };
  });

  const decodedMetrics = computed(() => {
    const item = workout.value;
    const detail = series.value;
    if (!item || !detail) return [];
    const s = detail.summary;
    const none = t.value.notProvided;
    const withUnit = (value: unknown, unit: string) => (isFiniteNumber(value) ? `${numberValue(value)} ${unit}` : none);
    const cloud = item.cloud_summary;
    const minSec = (seconds: number) => { const whole = Math.round(seconds); const h = Math.floor(whole / 3600); const m = Math.floor((whole % 3600) / 60); const s = String(whole % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
    const climbText = (meters: number, seconds?: number) => (isFiniteNumber(seconds) ? `${formatDistance(meters)} · ${minSec(seconds)}` : formatDistance(meters));
    return [
      // 轨迹和采样点数只在缺的时候才说；有的话图上就看得到。
      ...(detail.route.length ? [] : [{ label: t.value.decodedRoutePoints, value: none, ...WORKOUT_GLYPH.route }]),
      ...(detail.samples.length ? [] : [{ label: t.value.decodedSamples, value: none, ...WORKOUT_GLYPH.samples }]),
      { label: t.value.decodedPauses, value: detail.pauses.length ? numberValue(detail.pauses.length) : none, ...WORKOUT_GLYPH.pauses },
      // 骑行有踏频（转/分）时换成踏频两行；步频那两行对骑行没有意义。
      ...(isFiniteNumber(item.avg_cadence_rpm) || isFiniteNumber(item.max_cadence_rpm)
        ? [
            { label: t.value.decodedAvgPedalCadence, value: withUnit(item.avg_cadence_rpm, 'rpm'), ...WORKOUT_GLYPH.cadence },
            { label: t.value.decodedMaxPedalCadence, value: withUnit(item.max_cadence_rpm, 'rpm'), ...WORKOUT_GLYPH.cadenceMax },
          ]
        : [
            // 平均步频、平均步幅概要卡已经写了，这里只列最高步频。
            { label: t.value.decodedMaxCadence, value: withUnit(s.max_cadence, 'spm'), ...WORKOUT_GLYPH.cadenceMax },
          ]),
      ...(cycling.value ? [{ label: t.value.decodedAvgStride, value: withUnit(footStride.value, 'cm'), ...WORKOUT_GLYPH.stride }] : []),
      { label: t.value.decodedDescent, value: isFiniteNumber(s.elevation_loss_m) ? `${numberValue(toElevation(s.elevation_loss_m))} ${elevationUnitLabel()}` : none, ...WORKOUT_GLYPH.descent },
      { label: t.value.decodedMaxHr, value: withUnit(item.max_hr, 'bpm'), ...WORKOUT_GLYPH.hrMax },
      // 跑步功率和跑姿只有测得出来的表、只在跑步时才有；没有就写「未提供」，不写 0。
      // 功率先用手表自己的整场汇总（历史摘要），没有再用逐点序列算的。
      { label: t.value.decodedAvgPower, value: withUnit(cloud?.avg_power_w ?? s.average_power_watts, 'W'), ...WORKOUT_GLYPH.power },
      { label: t.value.decodedMaxPower, value: withUnit(cloud?.max_power_w ?? s.max_power_watts, 'W'), ...WORKOUT_GLYPH.powerMax },
      // 上下坡：手表把路线切成上坡 / 下坡两类路段，各自的距离和用时。没有就不出这两行。
      ...(isFiniteNumber(cloud?.uphill_distance_m) ? [{ label: t.value.decodedUphill, value: climbText(cloud!.uphill_distance_m!, cloud!.uphill_seconds), ...WORKOUT_GLYPH.ascent }] : []),
      ...(isFiniteNumber(cloud?.downhill_distance_m) ? [{ label: t.value.decodedDownhill, value: climbText(cloud!.downhill_distance_m!, cloud!.downhill_seconds), ...WORKOUT_GLYPH.descent }] : []),
      { label: t.value.decodedGroundContact, value: withUnit(s.average_ground_contact_ms, 'ms'), ...WORKOUT_GLYPH.contact },
      { label: t.value.decodedVerticalOscillation, value: isFiniteNumber(s.average_vertical_oscillation_mm) ? `${(s.average_vertical_oscillation_mm / 10).toFixed(1)} cm` : none, ...WORKOUT_GLYPH.oscillation },
      { label: t.value.decodedVerticalRatio, value: isFiniteNumber(s.average_vertical_ratio_pct) ? `${s.average_vertical_ratio_pct.toFixed(1)} %` : none, ...WORKOUT_GLYPH.ratio },
      { label: t.value.decodedBestEquivalentPace, value: isFiniteNumber(s.best_equivalent_pace_s_per_km) ? `${formatPaceSeconds(s.best_equivalent_pace_s_per_km)} ${paceUnitLabel()}` : none, ...WORKOUT_GLYPH.paceBest },
    ];
  });

  const syncBadge = computed(() => {
    const raw = appStatus.value?.last_cloud_sync_at;
    if (!raw) return t.value.notFetchedYet;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? t.value.timeUnknown : `${formatDate(raw, 'dated')} ${formatTime(raw)}`;
  });

  return {
    durationMinutes, formatClock, workoutArt, deviceName, deviceImage, deviceKind,
    heroMetrics, routeCanvas, chartCards, hrZones, decodedMetrics, syncBadge, slope,
    rhythmModel, steadyDrift, askSignal, driftTip,
  };
};

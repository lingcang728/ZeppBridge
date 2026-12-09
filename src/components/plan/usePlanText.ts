/**
 * 训练计划里的运动 / 强度 / 时长 / 目标 怎么写成当前界面语言的一句话。
 * 一个地方出文案：周列表、详情、步骤清单都用它，不各写一份。
 */
import { useMessages } from '../../i18n';
import { planMessages } from './plan.i18n';
import type { PlanActivity, PlanIntensity, PlanSport, PlanStep, PlanVariant } from '../../types/trainingPlan';

const pad = (value: number) => String(value).padStart(2, '0');
/** 秒 / 公里 → `5:30`。 */
export const paceText = (secondsPerKm: number): string => `${Math.floor(secondsPerKm / 60)}:${pad(Math.round(secondsPerKm % 60))}`;

export const usePlanText = () => {
  const t = useMessages(planMessages);

  const sport = (value: PlanSport): string => ({
    running: t.value.sportRunning,
    cycling: t.value.sportCycling,
    pool_swim: t.value.sportPoolSwim,
    open_water_swim: t.value.sportOpenWaterSwim,
  })[value];

  const intensity = (value: PlanIntensity): string => ({
    warmup: t.value.warmup,
    active: t.value.active,
    interval: t.value.interval,
    recovery: t.value.recovery,
    rest: t.value.restStep,
    cooldown: t.value.cooldown,
  })[value];

  /** 发不到手表的活动（走路、徒步……）照原样叫出名字。 */
  const activity = (value: PlanActivity): string => ({
    walking: t.value.activityWalking,
    hiking: t.value.activityHiking,
    strength: t.value.activityStrength,
    yoga: t.value.activityYoga,
    rowing: t.value.activityRowing,
    elliptical: t.value.activityElliptical,
    inline_skating: t.value.activityInlineSkating,
    cross_country_skiing: t.value.activityCrossCountrySkiing,
  })[value] ?? value;

  /** 子类型在当前语言里的叫法，尽量和手表上让用户选的那一项同名。 */
  const variant = (sportValue: PlanSport, value: PlanVariant | undefined): string | null => {
    if (!value) return null;
    if (sportValue === 'running') return ({ outdoor: t.value.variantOutdoorRun, treadmill: t.value.variantTreadmill, track: t.value.variantTrack, trail: t.value.variantTrail } as Record<string, string>)[value] ?? null;
    if (sportValue === 'cycling') return ({ outdoor: t.value.variantOutdoorRide, indoor: t.value.variantIndoorRide, mountain: t.value.variantMountain } as Record<string, string>)[value] ?? null;
    return null;
  };

  /** 总分钟 → 「45 分钟」「1 小时 28 分钟」。 */
  const minutes = (value: number): string => {
    if (value >= 60) return t.value.hoursMinutes(Math.floor(value / 60), value % 60);
    return t.value.minutes(value);
  };

  const length = (value: PlanStep['length']): string => {
    if (value.type === 'time') {
      if (value.seconds < 60) return t.value.seconds(value.seconds);
      const whole = value.seconds / 60;
      return minutes(Number.isInteger(whole) ? whole : Math.round(whole * 10) / 10);
    }
    if (value.meters >= 1000) return t.value.kilometers(String(Math.round(value.meters / 10) / 100));
    return t.value.meters(value.meters);
  };

  const target = (value: PlanStep['target']): string => {
    switch (value.type) {
      case 'heart_rate': return value.zone ? `Z${value.zone} · ${t.value.targetHr(value.low, value.high)}` : t.value.targetHr(value.low, value.high);
      case 'pace': return t.value.targetPace(paceText(value.fast), paceText(value.slow));
      case 'power': return t.value.targetPower(value.low, value.high);
      default: return t.value.targetOpen;
    }
  };

  return { t, sport, activity, variant, intensity, minutes, length, target };
};

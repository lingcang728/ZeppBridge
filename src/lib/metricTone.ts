/**
 * 每项指标在界面上用哪种类别色——**只有这一份**。
 *
 * 概览置顶磁贴和点进去的那张趋势卡必须同色（曾经静息心率封面红、点进去绿；
 * HRV (RMSSD) 封面蓝紫、点进去橙；活动时长封面黄、点进去绿）。以前磁贴、心率页、身体页、
 * 日常活动页各写各的颜色，同一个指标在不同地方是不同的颜色。现在它们都从这里取。
 *
 * 取的是当前主题色板里的值（深浅两套色相一致），在 computed / 模板里调用会跟着主题重算。
 */
import { resolvedTheme } from '../composables/useTheme';
import { chartPalettes, type ZeppSemanticColors } from './echartsTheme';

export type MetricTone = Exclude<keyof ZeppSemanticColors, 'sleep'> | 'sleepDeep' | 'sleepLight' | 'sleepRem';

const TONES: Record<string, MetricTone> = {
  // 睡眠与恢复
  resting_hr: 'heart',
  blood_pressure_systolic: 'heart',
  blood_pressure_diastolic: 'sleepLight',
  blood_pressure_pulse: 'stride',
  hrv: 'stride',
  hrv_rmssd: 'sleepLight',
  sleep_score: 'sleepRem',
  readiness: 'readiness',
  stress: 'calories',
  spo2: 'pace',
  spo2_odi: 'altitude',
  respiratory_rate: 'sleepRem',
  skin_temp_deviation: 'calories',
  // 心率（AI 页「静息心率 / 全天心率」两类，1A·A10）：都是心率页那条红线的颜色
  heart_rate: 'heart',
  // 本地周报（这一周）里的几项：与睡眠页 / 运动列表同色
  sleep_duration: 'sleepLight',
  sleep_start_regularity: 'sleepRem',
  workout_count: 'stride',
  // 活动与训练
  steps: 'brand',
  distance: 'distance',
  active_calories: 'calories',
  active_minutes: 'altitude',
  training_load: 'training',
  // 力量进步
  strength_top_weight: 'power',
  strength_reps: 'pace',
  strength_volume: 'stride',
  strength_one_rep_max: 'altitude',
  vo2max: 'vo2',
  // 乳酸阈值：阈值心率红、阈值配速蓝（牌面对角斜切双色，1A·A8）
  lactate_threshold_hr: 'heart',
  lactate_threshold_pace: 'pace',
  pai_total: 'calories',
  // 身体
  weight: 'distance',
  bmi: 'stride',
  body_fat_rate: 'calories',
  muscle_mass: 'stride',
  body_water_rate: 'pace',
  bone_mass: 'altitude',
  visceral_fat: 'calories',
  bmr: 'calories',
  height: 'altitude',
  // 饮食
  intake_calories: 'calories',
  intake_protein_g: 'stride',
  intake_fat_g: 'altitude',
  intake_carbs_g: 'pace',
};

export const metricTone = (metric: string): MetricTone => TONES[metric] ?? 'brand';

/** 类别色在给定色板里的实际值。 */
export const toneColor = (tone: MetricTone, colors: ZeppSemanticColors): string => {
  if (tone === 'sleepDeep') return colors.sleep.deep;
  if (tone === 'sleepLight') return colors.sleep.light;
  if (tone === 'sleepRem') return colors.sleep.rem;
  return colors[tone];
};

/** 这项指标在当前主题下的颜色。 */
export const metricColor = (metric: string): string =>
  toneColor(metricTone(metric), chartPalettes[resolvedTheme.value].series);

/** `a` 占 `ratio`，其余是 `b`（canvas 要真颜色，用不了 color-mix）。 */
const mixHex = (a: string, b: string, ratio: number): string => {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(channel(a, at) * ratio + channel(b, at) * (1 - ratio)).toString(16).padStart(2, '0')).join('')}`;
};

/** 九大肌群的颜色：运动详情的肌群胶囊、训练页每周肌群图同一份。
 *  各占一个色相（以前背、腿、肩三块都是绿，叠在一根柱子里分不开）：背蓝、腿绿、胸红、肩黄、三头青、核心橙；
 *  二头紫、臀粉、前臂灰蓝是调出来的色，和前面六种都隔开。 */
const MUSCLE_TONES: Record<string, MetricTone> = {
  chest: 'heart', back: 'pace', legs: 'training', shoulders: 'altitude', triceps: 'stride', core: 'calories',
};
export const muscleColor = (group: string): string => {
  const colors = chartPalettes[resolvedTheme.value].series;
  if (group === 'biceps') return mixHex(colors.sleep.deep, colors.heart, 0.35);
  if (group === 'glutes') return mixHex(colors.heart, colors.sleep.light, 0.35);
  if (group === 'forearms') return mixHex(colors.brand, colors.sleep.deep, 0.55);
  return toneColor(MUSCLE_TONES[group] ?? 'brand', colors);
};

/** 年龄魔方的六面。六种颜色拼在一起，要一眼分得开：步数和最大摄氧量平时都是绿，这里最大摄氧量用蓝；
 *  睡眠的蓝紫往紫里偏一点，和它隔开。 */
export const ageFaceColor = (factor: string): string => {
  const colors = chartPalettes[resolvedTheme.value].series;
  if (factor === 'sleep') return mixHex(colors.sleep.light, colors.heart, 0.78);
  const tones: Record<string, MetricTone> = { steps: 'brand', aerobic: 'stride', strength: 'power', vo2max: 'pace', resting_hr: 'heart' };
  return toneColor(tones[factor] ?? 'brand', colors);
};

/**
 * 心率区间色：Z0 → Z5 由凉到热（蓝、薄荷绿、黄绿、黄、橙、红）。运动详情的心率图和区间卡、运动列表每行的细条、
 * 训练状态页的区间（那一页是 Z1–Z5）全从这里取，同一个 Zn 在哪儿都是同一个颜色。
 * 薄荷绿不在图表语义色里（tokens.css 的 --route-mint），canvas 要真颜色，所以写在这里。
 */
const ZONE_MINT = { dark: '#2FA96B', light: '#22875C' } as const;
export const hrZoneColor = (index: number, theme: 'dark' | 'light' = resolvedTheme.value): string => {
  const s = chartPalettes[theme].series;
  return [s.pace, ZONE_MINT[theme], s.training, s.altitude, s.calories, s.heart][Math.min(5, Math.max(0, Math.round(index)))]!;
};

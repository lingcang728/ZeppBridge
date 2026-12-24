import { metricColor } from '../../lib/metricTone';
import { isFiniteNumber } from '../../lib/format';
import {
  bodyHeightUnitLabel,
  bodyMassUnitLabel,
  temperatureDeltaUnitLabel,
  toBodyHeight,
  toBodyMass,
  toTemperatureDelta,
} from '../../lib/units';
import type { MetricSeries, MetricSeriesPoint } from '../../types';
import type { bodyStatusMessages } from '../BodyStatus.i18n';

/* 身体状态页的卡片清单与分组（从 BodyStatus.vue 搬出来，内容不变）。 */
type BodyStatusText = typeof bodyStatusMessages.zh;

export interface BodyCard {
  metric: string;
  label: string;
  color: string;
  unit: string;
  decimals?: number;
  showSpread?: boolean;
  emptyText?: string;
  chart?: 'line' | 'bar' | 'dot';
  calendarAxis?: boolean;
  /**
   * 显示前的换算。只有体重系需要：库里一律是千克和厘米（导出契约不变），
   * 界面按用户选的单位制显示。返回 `undefined` 表示不换算。
   */
  convert?: (value: number) => number;
}

/**
 * Everything on this screen already sits in the local library — this page is
 * presentation, not collection. The list is fixed so the backend can refuse
 * any name it does not have a unit for.
 */
const VITALS_METRICS = [
  'blood_pressure_systolic',
  'blood_pressure_diastolic',
  'blood_pressure_pulse',
  'readiness',
  'stress',
  'spo2',
  'spo2_odi',
  'hrv',
  'hrv_rmssd',
  'respiratory_rate',
  'skin_temp_deviation',
  'resting_hr',
];

/**
 * 体重与体成分。前三项在真实账号上核对过；后面几项要有体脂秤才会有值。
 *
 * 没有秤的账号**不会**在这里看到九张空卡片。这一版之前是那样的，理由是
 * 「空卡片是事实，不是故障」——事实没错，但九张一模一样的「近 180 天无记录」
 * 只是噪音，把真正有数据的东西挤到了屏幕外。现在没有数据的卡片直接不渲染，
 * 整组都空时留一句话说明为什么。**这不是补 0，也不是隐藏缺失**：缺的值仍然
 * 是缺的，只是不再用一张卡片来复述一遍。
 */
const BODY_METRICS = [
  'weight',
  'bmi',
  'body_fat_rate',
  'muscle_mass',
  'body_water_rate',
  'bone_mass',
  'visceral_fat',
  'bmr',
  'height',
];

/**
 * 饮食。手动记录，所以天然是稀疏的——同样遵守上面那条：没有就不显示。
 *
 * 字段名（`calories` / `protein` / `fat` / `carbohydrate`）来自生态而不是我们
 * 见过的真实报文，所以「一条都没有」在这里是常态，不代表出错。
 */
const INTAKE_METRICS = ['intake_calories', 'intake_protein_g', 'intake_fat_g', 'intake_carbs_g'];

export const METRICS = [...VITALS_METRICS, ...BODY_METRICS, ...INTAKE_METRICS];

export type CardGroup = 'vitals' | 'body' | 'intake';

export const groupOf = (metric: string): CardGroup => {
  if (INTAKE_METRICS.includes(metric)) return 'intake';
  if (BODY_METRICS.includes(metric)) return 'body';
  return 'vitals';
};

export const buildBodyCards = (t: BodyStatusText): BodyCard[] => [
  { metric: 'blood_pressure_systolic', label: t.systolicLabel, color: metricColor('blood_pressure_systolic'), unit: 'mmHg', showSpread: true, chart: 'dot', calendarAxis: true },
  { metric: 'blood_pressure_diastolic', label: t.diastolicLabel, color: metricColor('blood_pressure_diastolic'), unit: 'mmHg', showSpread: true, chart: 'dot', calendarAxis: true },
  { metric: 'blood_pressure_pulse', label: t.bloodPressurePulseLabel, color: metricColor('blood_pressure_pulse'), unit: 'bpm', showSpread: true, chart: 'dot', calendarAxis: true },
  {
    metric: 'readiness',
    label: t.readinessLabel,
    color: metricColor('readiness'),
    unit: t.unitScore,
  },
  {
    metric: 'stress',
    label: t.stressLabel,
    color: metricColor('stress'),
    unit: t.unitScore,
    showSpread: true,
  },
  {
    metric: 'spo2',
    label: t.spo2Label,
    color: metricColor('spo2'),
    unit: '%',
    showSpread: true,
    // 整数百分比、天天只差一两格：连成折线全是尖角。画成点，竖条是当天从最低到最高。
    chart: 'dot',
    calendarAxis: true,
    emptyText: t.spo2Empty,
  },
  {
    metric: 'spo2_odi',
    label: t.odiLabel,
    color: metricColor('spo2_odi'),
    unit: t.unitPerHour,
    decimals: 1,
  },
  {
    metric: 'hrv',
    label: 'HRV (SDNN)',
    color: metricColor('hrv'),
    unit: 'ms',
    showSpread: true,
  },
  {
    metric: 'hrv_rmssd',
    label: 'HRV (RMSSD)',
    color: metricColor('hrv_rmssd'),
    unit: 'ms',
    showSpread: true,
  },
  {
    metric: 'respiratory_rate',
    label: t.respiratoryLabel,
    color: metricColor('respiratory_rate'),
    unit: t.unitBreathsPerMinute,
    decimals: 1,
    showSpread: true,
  },
  {
    // 相对个人基线的偏移，不是体温：0 就是「和平时一样」。
    metric: 'skin_temp_deviation',
    label: t.skinTempLabel,
    color: metricColor('skin_temp_deviation'),
    unit: temperatureDeltaUnitLabel(),
    decimals: 2,
    convert: toTemperatureDelta,
  },
  {
    metric: 'resting_hr',
    label: t.restingLabel,
    color: metricColor('resting_hr'),
    unit: 'bpm',
  },
  {
    metric: 'weight',
    label: t.weightLabel,
    color: metricColor('weight'),
    unit: bodyMassUnitLabel(),
    decimals: 1,
    showSpread: true,
    emptyText: t.scaleEmpty,
    convert: toBodyMass,
  },
  {
    metric: 'bmi',
    label: t.bmiLabel,
    color: metricColor('bmi'),
    // BMI 是个比值，两种单位制下是同一个数，不换算。
    unit: '',
    decimals: 1,
    emptyText: t.scaleEmpty,
  },
  {
    metric: 'body_fat_rate',
    label: t.fatLabel,
    color: metricColor('body_fat_rate'),
    unit: '%',
    decimals: 1,
    showSpread: true,
  },
  {
    metric: 'muscle_mass',
    label: t.muscleLabel,
    color: metricColor('muscle_mass'),
    unit: bodyMassUnitLabel(),
    decimals: 1,
    convert: toBodyMass,
  },
  {
    metric: 'body_water_rate',
    label: t.waterLabel,
    color: metricColor('body_water_rate'),
    unit: '%',
    decimals: 1,
  },
  {
    metric: 'bone_mass',
    label: t.boneLabel,
    color: metricColor('bone_mass'),
    unit: bodyMassUnitLabel(),
    decimals: 2,
    convert: toBodyMass,
  },
  {
    metric: 'visceral_fat',
    label: t.visceralLabel,
    color: metricColor('visceral_fat'),
    unit: t.unitGrade,
  },
  {
    metric: 'bmr',
    label: t.bmrLabel,
    color: metricColor('bmr'),
    unit: t.unitKcalPerDay,
  },
  {
    metric: 'height',
    label: t.heightLabel,
    color: metricColor('height'),
    unit: bodyHeightUnitLabel(),
    decimals: 1,
    convert: toBodyHeight,
  },
  // 摄入。柱状而不是折线，而且轴上保留没记的日子：手动记录一周漏两天是常态，
  // 折线会把中间那两天连成一条看不出断点的线，读起来像天天都记了。
  {
    metric: 'intake_calories',
    label: t.intakeCaloriesLabel,
    color: metricColor('intake_calories'),
    unit: t.unitKcal,
    chart: 'bar',
    calendarAxis: true,
  },
  {
    metric: 'intake_protein_g',
    label: t.proteinLabel,
    color: metricColor('intake_protein_g'),
    unit: t.unitGram,
    chart: 'bar',
    calendarAxis: true,
  },
  {
    metric: 'intake_fat_g',
    label: t.fatIntakeLabel,
    color: metricColor('intake_fat_g'),
    unit: t.unitGram,
    chart: 'bar',
    calendarAxis: true,
  },
  {
    metric: 'intake_carbs_g',
    label: t.carbsLabel,
    color: metricColor('intake_carbs_g'),
    unit: t.unitGram,
    chart: 'bar',
    calendarAxis: true,
  },
];

/**
 * 换算整条序列，包括 min/max/latest 和那三个汇总值。
 *
 * 漏掉其中任何一个都会出现「曲线是磅、下面的平均值还是千克」这种同一张卡上
 * 自相矛盾的读数，而那比只有公制要糟得多——用户不会怀疑它，只会照着用。
 */
export const convertSeries = (
  source: MetricSeries | null,
  convert?: (value: number) => number,
): MetricSeries | null => {
  if (!source || !convert) return source;
  const num = (value: number | null | undefined): number | null | undefined =>
    isFiniteNumber(value) ? convert(value) : value;
  const point = (item: MetricSeriesPoint): MetricSeriesPoint => ({
    ...item,
    value: convert(item.value),
    min: num(item.min),
    max: num(item.max),
  });
  return {
    ...source,
    points: source.points.map(point),
    latest: source.latest ? point(source.latest) : source.latest,
    average: num(source.average) ?? null,
    minimum: num(source.minimum) ?? null,
    maximum: num(source.maximum) ?? null,
  };
};


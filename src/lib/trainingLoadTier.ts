import { defineMessages, messagesOf } from '../i18n';
import { isFiniteNumber } from './format';

/*
 * 训练负荷旁边那个词（概览和训练页共用）。
 *
 * 只有手表给了个人目标区间才归档。没有区间就不给词：卡上已经有「比平时高 / 低」那一行，
 * 再拿一把人人相同的固定尺子分档，会和它说反话（负荷 409 写着「较高」，旁边又是「比平时低 224」）。
 */

const messages = defineMessages(
  { belowOptimal: '低于最佳区间', optimal: '最佳区间', aboveOptimal: '高于最佳区间', overreaching: '过量' },
  { belowOptimal: 'below optimal', optimal: 'optimal', aboveOptimal: 'above optimal', overreaching: 'overreaching' },
  { belowOptimal: 'por debajo de lo óptimo', optimal: 'óptima', aboveOptimal: 'por encima de lo óptimo', overreaching: 'sobrecarga' },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/trainingLoadTier',
);

/** 手表给的个人目标区间（最佳区间下限 / 上限、过量线），和 7 日负荷同一刻度。 */
export interface TrainingLoadTarget { optimal_min: number; optimal_max: number; overreaching?: number | null }

export type TrainingLoadZone = 'belowOptimal' | 'optimal' | 'aboveOptimal' | 'overreaching';

/** 按手表的目标区间归档；没有读数或区间不完整（缺上下限、上限不大于下限）返回 null。 */
export const trainingLoadZone = (
  load: number | null | undefined,
  target?: TrainingLoadTarget | null,
): TrainingLoadZone | null => {
  if (!isFiniteNumber(load) || !target) return null;
  const { optimal_min: low, optimal_max: high, overreaching: over } = target;
  if (!isFiniteNumber(low) || !isFiniteNumber(high) || high <= low) return null;
  if (load < low) return 'belowOptimal';
  if (load <= high) return 'optimal';
  if (isFiniteNumber(over) && over > high && load >= over) return 'overreaching';
  return 'aboveOptimal';
};

/** 直接给卡片的文案；没有个人区间就是 null。 */
export const trainingLoadTierText = (load: number | null | undefined, target?: TrainingLoadTarget | null): string | null => {
  const zone = trainingLoadZone(load, target);
  return zone && messagesOf(messages)[zone];
};

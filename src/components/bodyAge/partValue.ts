/** 一项读数怎么写：睡眠写成几小时几分，其余是数字加单位。 */
import { formatDuration, formatMetric } from '../../lib/format';
import { messagesOf } from '../../i18n';
import type { AgePartKey } from '../../types/bodyAge';
import { bodyAgeMessages } from './bodyAge.i18n';

export const partValue = (part: AgePartKey, value: number | null | undefined): string => {
  if (value === null || value === undefined) return '—';
  const units = messagesOf(bodyAgeMessages).units;
  switch (part) {
    case 'sleep_duration': return formatDuration(value * 60);
    case 'daily_steps': return `${formatMetric(Math.round(value))} ${units.steps}`;
    case 'aerobic_volume': return `${formatMetric(value, 1)} ${units.met}`;
    case 'vigorous_share': return `${formatMetric(value)}%`;
    case 'strength_minutes': return `${formatMetric(value)} ${units.minutes}`;
    case 'vo2max': return `${formatMetric(value, 1)} ${units.vo2}`;
    case 'resting_hr': return `${formatMetric(value)} ${units.bpm}`;
  }
};

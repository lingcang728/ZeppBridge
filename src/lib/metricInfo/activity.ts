import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·日常活动域（D6）：steps / distance / active_calories / active_minutes。
 *
 * 来源事实（docs/reference/official-api-facts.zh-CN.md §2、normalizer/tests/official.rs）：官方授权与「高级数据」都会给
 * 每日步数、距离、活动热量；活动分钟只有「高级数据」（官方每日汇总不带它）。
 */

const messages = defineMessages(
  {
    stepsWhat: '一天走了多少步。',
    stepsHow: '手表的每日汇总。',
    distanceWhat: '一天一共移动了多远。',
    distanceHow: '手表的每日汇总。',
    active_caloriesWhat: '活动时消耗的热量。',
    active_caloriesHow: '手表的每日汇总。',
    active_minutesWhat: '一天里动起来的分钟数。',
    active_minutesHow: '手表的每日汇总，通过「高级数据」同步。',
  },
  {
    stepsWhat: 'Steps taken in a day.',
    stepsHow: 'The watch’s daily summary.',
    distanceWhat: 'How far you moved in a day.',
    distanceHow: 'The watch’s daily summary.',
    active_caloriesWhat: 'Calories burned by moving.',
    active_caloriesHow: 'The watch’s daily summary.',
    active_minutesWhat: 'Minutes spent moving in a day.',
    active_minutesHow: 'The watch’s daily summary. Synced through advanced data.',
  },
  {
    stepsWhat: 'Los pasos de un día.',
    stepsHow: 'El resumen diario del reloj.',
    distanceWhat: 'La distancia recorrida en un día.',
    distanceHow: 'El resumen diario del reloj.',
    active_caloriesWhat: 'Las calorías quemadas al moverte.',
    active_caloriesHow: 'El resumen diario del reloj.',
    active_minutesWhat: 'Los minutos en movimiento de un día.',
    active_minutesHow: 'El resumen diario del reloj. Llega por los datos avanzados.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/activity',
);

export const ACTIVITY_METRICS = [
  'steps',
  'distance',
  'active_calories',
  'active_minutes',
] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const activityInfo = (metric: string): { what: string; how: string } | null => {
  if (!(ACTIVITY_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·睡眠详情域（D6）：时长、评分、近 7 天结构三张主卡与阶段卡。
 * 阶段说明（深睡 / 浅睡 / REM / 清醒）也走同一个「?」浮层（sleep_stages），和时长、评分一个结构。
 * 页脚那句「只展示云端给的阶段汇总」是整页的口径，留在页脚，不进浮层重复。
 */

const messages = defineMessages(
  {
    sleep_durationWhat: '这一晚睡着的时间。',
    sleep_durationHow: '来自 Zepp 的睡眠记录。记录里缺时长时，用起止时间和各阶段推算。',
    sleep_scoreWhat: '手表给这一晚打的分，满分 100。',
    sleep_scoreHow: '跟着睡眠记录一起同步。',
    sleep_weeklyWhat: '最近 7 晚，每个睡眠阶段睡了多久。',
    sleep_weeklyHow: '跟着睡眠记录一起同步。',
    sleep_stagesWhat: '深睡：恢复体力。浅睡：一晚里最长的一段。REM：多数的梦在这时候做。清醒：夜里醒着的时间。',
    sleep_stagesHow: '手表划分好，跟着睡眠记录一起同步。',
  },
  {
    sleep_durationWhat: 'How long you were asleep that night.',
    sleep_durationHow: 'From the Zepp sleep record. When the length is missing, it is worked out from the start, end and stages.',
    sleep_scoreWhat: 'The watch’s score for the night, out of 100.',
    sleep_scoreHow: 'Synced with the sleep record.',
    sleep_weeklyWhat: 'Time in each sleep stage over the last 7 nights.',
    sleep_weeklyHow: 'Synced with the sleep record.',
    sleep_stagesWhat: 'Deep: your body recovers. Light: the longest part of the night. REM: when most dreams happen. Awake: time awake in the night.',
    sleep_stagesHow: 'Split up by the watch and synced with the sleep record.',
  },
  {
    sleep_durationWhat: 'El tiempo que dormiste esa noche.',
    sleep_durationHow: 'Del registro de sueño de Zepp. Si falta la duración, se deduce del inicio, el final y las fases.',
    sleep_scoreWhat: 'La puntuación que da el reloj a la noche, sobre 100.',
    sleep_scoreHow: 'Llega con el registro de sueño.',
    sleep_weeklyWhat: 'El tiempo en cada fase de sueño en las últimas 7 noches.',
    sleep_weeklyHow: 'Llega con el registro de sueño.',
    sleep_stagesWhat: 'Profundo: el cuerpo se recupera. Ligero: la parte más larga de la noche. REM: cuando más se sueña. Despierto: el tiempo en vela.',
    sleep_stagesHow: 'Las separa el reloj y llegan con el registro de sueño.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/sleep',
);

export const SLEEP_METRICS = ['sleep_duration', 'sleep_score', 'sleep_weekly', 'sleep_stages'] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const sleepInfo = (metric: string): { what: string; how: string } | null => {
  if (!(SLEEP_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

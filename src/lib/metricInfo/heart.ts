import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·心率页的两张非趋势卡（D6）：最近 24 小时曲线卡与每日最高卡。
 * 静息心率 / HRV 趋势卡共用 vitals 域那两段。
 */

const messages = defineMessages(
  {
    heart_rate_24hWhat: '最近 24 小时、48 小时或 7 天，每次测到的心率。',
    heart_rate_24hHow: '最新、平均、最低、最高，都从这些读数里算。',
    daily_max_hrWhat: '每天心率的最高、平均和最低。',
    daily_max_hrHow: '从当天每次测到的心率里算。',
  },
  {
    heart_rate_24hWhat: 'Every heart rate reading over the last 24 hours, 48 hours or 7 days.',
    heart_rate_24hHow: 'Latest, average, lowest and highest all come from these readings.',
    daily_max_hrWhat: 'The highest, average and lowest heart rate of each day.',
    daily_max_hrHow: 'Worked out from every reading that day.',
  },
  {
    heart_rate_24hWhat: 'Cada lectura de frecuencia cardíaca de las últimas 24 horas, 48 horas o 7 días.',
    heart_rate_24hHow: 'El último valor, la media, el mínimo y el máximo salen de estas lecturas.',
    daily_max_hrWhat: 'La frecuencia cardíaca máxima, media y mínima de cada día.',
    daily_max_hrHow: 'Se calcula con todas las lecturas del día.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/heart',
);

export const HEART_METRICS = ['heart_rate_24h', 'daily_max_hr'] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const heartInfo = (metric: string): { what: string; how: string } | null => {
  if (!(HEART_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

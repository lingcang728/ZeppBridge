import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·训练域（D6）：vo2max / training_load / pai_total /
 * lactate_threshold / training_balance。
 *
 * 来源事实（docs/reference/official-api-facts.zh-CN.md §3、storage/metrics.rs）：VO₂max、日度训练负荷、乳酸阈只有
 * 「高级数据」；PAI 官方授权也会同步（/users/-/openData/PaiSummary）；负荷平衡
 * 的急慢比是 ZeppBridge 本机按单次运动负荷算的（7 天之和 ÷ 28 天之和 ÷ 4，窗口不完整不给）。
 */

const messages = defineMessages(
  {
    vo2maxWhat: '每公斤体重每分钟最多能用多少氧气，ml/kg/min。',
    vo2maxHow: '户外跑步以后由手表估算，通过「高级数据」同步。',
    training_loadWhat: '最近 7 天一共练了多少。',
    training_loadHow: '手表每天算好，通过「高级数据」同步。档位由 ZeppBridge 划分。',
    pai_totalWhat: '最近 7 天的活动积分。',
    pai_totalHow: 'Zepp 算好，每天滚动更新。',
    lactate_thresholdWhat: '再快一点就会很快累下来的那条线，用心率和配速表示。',
    lactate_thresholdHow: '高强度跑步以后由手表估算，通过「高级数据」同步。',
    training_balanceWhat: '最近 7 天练得比平时多还是少。1 和平时一样，1.3 多三成。',
    training_balanceHow: '最近 7 天的负荷 ÷ 最近 28 天平均每周的负荷。只算「高级数据」同步完整的日子。',
    aerobic_efficiencyWhat: '心脏每跳一下能跑多少米，数字越大越省力。',
    aerobic_efficiencyHow: '速度 ÷ 平均心率。气温和露点由手表记录。',
  },
  {
    vo2maxWhat: 'The most oxygen you can use per kilogram per minute, in ml/kg/min.',
    vo2maxHow: 'Estimated by the watch after outdoor runs. Synced through advanced data.',
    training_loadWhat: 'How much you trained over the last 7 days.',
    training_loadHow: 'Worked out by the watch each day and synced through advanced data. ZeppBridge sets the bands.',
    pai_totalWhat: 'Your activity score over the last 7 days.',
    pai_totalHow: 'Worked out by Zepp and rolled forward daily.',
    lactate_thresholdWhat: 'The point where going any faster tires you quickly, shown as a heart rate and a pace.',
    lactate_thresholdHow: 'Estimated by the watch after hard runs. Synced through advanced data.',
    training_balanceWhat: 'Whether you trained more or less than usual in the last 7 days. 1 is the same, 1.3 is 30% more.',
    training_balanceHow: 'Load over the last 7 days ÷ average weekly load over the last 28. Only days fully synced through advanced data are used.',
    aerobic_efficiencyWhat: 'Metres covered per heartbeat. Higher means less effort.',
    aerobic_efficiencyHow: 'Speed ÷ average heart rate. Temperature and dew point are recorded by the watch.',
  },
  {
    vo2maxWhat: 'El máximo oxígeno que puedes usar por kilo y minuto, en ml/kg/min.',
    vo2maxHow: 'Lo estima el reloj tras correr al aire libre. Llega por los datos avanzados.',
    training_loadWhat: 'Cuánto entrenaste en los últimos 7 días.',
    training_loadHow: 'Lo calcula el reloj cada día y llega por los datos avanzados. ZeppBridge fija las franjas.',
    pai_totalWhat: 'Tu puntuación de actividad de los últimos 7 días.',
    pai_totalHow: 'Lo calcula Zepp y se renueva cada día.',
    lactate_thresholdWhat: 'El punto a partir del cual te cansas enseguida, en frecuencia cardíaca y ritmo.',
    lactate_thresholdHow: 'Lo estima el reloj tras carreras intensas. Llega por los datos avanzados.',
    training_balanceWhat: 'Si entrenaste más o menos de lo habitual en los últimos 7 días. 1 es igual; 1,3 es un 30 % más.',
    training_balanceHow: 'Carga de los últimos 7 días ÷ carga semanal media de los últimos 28. Solo usa los días sincronizados por completo por los datos avanzados.',
    aerobic_efficiencyWhat: 'Los metros que avanzas por latido. Cuanto más alto, menos esfuerzo.',
    aerobic_efficiencyHow: 'Velocidad ÷ frecuencia cardíaca media. El reloj registra la temperatura y el punto de rocío.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/training',
);

export const TRAINING_METRICS = [
  'vo2max',
  'training_load',
  'pai_total',
  'lactate_threshold',
  'training_balance',
  'aerobic_efficiency',
] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const trainingInfo = (metric: string): { what: string; how: string } | null => {
  if (!(TRAINING_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·生命体征域（D6）：readiness / stress / spo2 / spo2_odi / hrv /
 * hrv_rmssd / respiratory_rate / resting_hr。身体状态页与心率页共用同一份。
 *
 * 第两段只说核对过的事实（docs/reference/official-api-facts.zh-CN.md §3 与 OfficialOnlyNote）：官方授权有睡眠、心率、
 * 步数、运动、PAI、体重；HRV、血氧、压力、准备度、呼吸率只有「高级数据」。
 * 官方 HRV 数值算法未定义，不许写进 SDNN / RMSSD 列，文案也不冒充。
 */

const messages = defineMessages(
  {
    readinessWhat: '今天身体恢复得怎么样，用一个分数表示。',
    readinessHow: '手表用前一晚的睡眠、HRV 和静息心率算好，通过「高级数据」同步。',
    stressWhat: '一天里的压力高低。',
    stressHow: '手表大约每五分钟测一次，通过「高级数据」同步。',
    spo2What: '血液里带着氧气的血红蛋白占多少，%。',
    spo2How: '手表每次测到的读数，通过「高级数据」同步。',
    spo2_odiWhat: '睡着时，平均每小时血氧下降几次，越少越好。',
    spo2_odiHow: '手表夜里监测血氧时给出，通过「高级数据」同步。',
    hrvWhat: '心跳间隔的波动，按 SDNN 算，ms。',
    hrvHow: '通过「高级数据」同步。',
    hrv_rmssdWhat: '相邻两次心跳间隔的差别，按 RMSSD 算，ms。',
    hrv_rmssdHow: '手表夜里测，通过「高级数据」同步。',
    respiratory_rateWhat: '睡着时每分钟呼吸几次。',
    respiratory_rateHow: '通过「高级数据」同步。',
    skin_temp_deviationWhat: '夜里手腕皮肤比平时热多少或凉多少。',
    skin_temp_deviationHow: '手表算准备度时给出，通过「高级数据」同步。',
    resting_hrWhat: '安静时每分钟心跳多少下。',
    resting_hrHow: '手表每天给出一个，通过「高级数据」同步。',
  },
  {
    readinessWhat: 'A score for how well your body has recovered today.',
    readinessHow: 'The watch works it out from last night’s sleep, HRV and resting heart rate. Synced through advanced data.',
    stressWhat: 'How high your stress was through the day.',
    stressHow: 'The watch checks about every five minutes. Synced through advanced data.',
    spo2What: 'The share of haemoglobin in your blood carrying oxygen, in %.',
    spo2How: 'Each reading the watch takes. Synced through advanced data.',
    spo2_odiWhat: 'How many times an hour your SpO₂ drops during sleep. Fewer is better.',
    spo2_odiHow: 'Reported by the watch’s overnight SpO₂ monitoring. Synced through advanced data.',
    hrvWhat: 'How much the time between heartbeats varies, as SDNN, in ms.',
    hrvHow: 'Synced through advanced data.',
    hrv_rmssdWhat: 'How much one heartbeat interval differs from the next, as RMSSD, in ms.',
    hrv_rmssdHow: 'Measured overnight. Synced through advanced data.',
    respiratory_rateWhat: 'Breaths per minute while you sleep.',
    respiratory_rateHow: 'Synced through advanced data.',
    skin_temp_deviationWhat: 'How much warmer or cooler your wrist was overnight than usual.',
    skin_temp_deviationHow: 'Reported by the watch along with readiness. Synced through advanced data.',
    resting_hrWhat: 'Heartbeats per minute at rest.',
    resting_hrHow: 'The watch gives one each day. Synced through advanced data.',
  },
  {
    readinessWhat: 'Una puntuación de lo recuperado que está hoy tu cuerpo.',
    readinessHow: 'El reloj la calcula con el sueño de anoche, la HRV y la FC en reposo. Llega por los datos avanzados.',
    stressWhat: 'Lo alto que estuvo el estrés durante el día.',
    stressHow: 'El reloj la mide cada cinco minutos, más o menos. Llega por los datos avanzados.',
    spo2What: 'La parte de la hemoglobina de la sangre que lleva oxígeno, en %.',
    spo2How: 'Cada lectura que toma el reloj. Llega por los datos avanzados.',
    spo2_odiWhat: 'Cuántas veces por hora baja la SpO₂ mientras duermes. Cuantas menos, mejor.',
    spo2_odiHow: 'La da el reloj al vigilar la SpO₂ por la noche. Llega por los datos avanzados.',
    hrvWhat: 'Cuánto varía el tiempo entre latidos, como SDNN, en ms.',
    hrvHow: 'Llega por los datos avanzados.',
    hrv_rmssdWhat: 'Cuánto cambia el intervalo de un latido al siguiente, como RMSSD, en ms.',
    hrv_rmssdHow: 'Se mide por la noche. Llega por los datos avanzados.',
    respiratory_rateWhat: 'Las respiraciones por minuto mientras duermes.',
    respiratory_rateHow: 'Llega por los datos avanzados.',
    skin_temp_deviationWhat: 'Cuánto más caliente o fría estuvo tu muñeca por la noche respecto a lo habitual.',
    skin_temp_deviationHow: 'La da el reloj junto con la preparación. Llega por los datos avanzados.',
    resting_hrWhat: 'Los latidos por minuto en reposo.',
    resting_hrHow: 'El reloj da una cada día. Llega por los datos avanzados.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/vitals',
);

export const VITALS_METRICS = [
  'readiness',
  'stress',
  'spo2',
  'spo2_odi',
  'hrv',
  'hrv_rmssd',
  'respiratory_rate',
  'skin_temp_deviation',
  'resting_hr',
] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const vitalsInfo = (metric: string): { what: string; how: string } | null => {
  if (!(VITALS_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

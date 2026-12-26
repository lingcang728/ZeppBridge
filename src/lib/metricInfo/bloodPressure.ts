import { defineMessages, messagesOf } from '../../i18n';

const messages = defineMessages({
  systolic: '收缩压：心脏收缩时的压力，单位 mmHg。',
  diastolic: '舒张压：心脏舒张时的压力，单位 mmHg。',
  pulse: '脉搏：测血压时一起测到的心跳数，单位 bpm。',
  how: '每次测量的成对读数，经「高级数据」同步，实验功能。',
}, {
  systolic: 'Systolic pressure during heart contraction, in mmHg.',
  diastolic: 'Diastolic pressure between heartbeats, in mmHg.',
  pulse: 'Pulse: heartbeats per minute taken with the blood-pressure reading, in bpm.',
  how: 'Paired readings from each measurement, synced via advanced data. Experimental.',
}, {
  systolic: 'Presión sistólica durante la contracción del corazón, en mmHg.',
  diastolic: 'Presión diastólica entre latidos, en mmHg.',
  pulse: 'Pulso: latidos por minuto tomados junto con la presión, en bpm.',
  how: 'Pares de valores de cada medición, por los datos avanzados. Función experimental.',
}, 'lib/metricInfo/bloodPressure');

/** `blood_pressure` 是合在一张卡上的整组。 */
export const BLOOD_PRESSURE_METRICS = ['blood_pressure', 'blood_pressure_systolic', 'blood_pressure_diastolic', 'blood_pressure_pulse'];
export const bloodPressureInfo = (metric: string) => {
  if (!BLOOD_PRESSURE_METRICS.includes(metric)) return null;
  const t = messagesOf(messages);
  if (metric === 'blood_pressure') return { what: `${t.systolic} ${t.diastolic} ${t.pulse}`, how: t.how };
  return { what: metric.endsWith('_systolic') ? t.systolic : metric.endsWith('_diastolic') ? t.diastolic : t.pulse, how: t.how };
};

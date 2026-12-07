import { defineMessages, useMessages } from '../../i18n';

/** 心率区间卡底部的「结束后心率回落」。 */
const messages = defineMessages(
  {
    title: '结束后心率回落',
    atEnd: (bpm: string) => `结束时 ${bpm}`,
    after: (minutes: number) => `${minutes} 分钟后`,
    source: '取自全天心率，每分钟一个点',
  },
  {
    title: 'Heart rate after the workout',
    atEnd: (bpm: string) => `${bpm} at the end`,
    after: (minutes: number) => `${minutes} min later`,
    source: 'From all-day heart rate, one point a minute',
  },
  {
    title: 'Frecuencia cardiaca al terminar',
    atEnd: (bpm: string) => `${bpm} al terminar`,
    after: (minutes: number) => `${minutes} min después`,
    source: 'Del pulso de todo el día, un punto por minuto',
  },
  'components/workout/hrRecovery',
);

export const useHrRecoveryText = () => useMessages(messages);

import { defineMessages, useMessages } from '../../i18n';

export const sleepSignalsMessages = defineMessages(
  {
    nadirTrackTag: (time: string, bpm: number) => `${time} · ${bpm} bpm`,
    nadirLatePill: (time: string) => `心率直到${time}才降到最低`,
    nadirPopTitle: '夜间心率降得偏晚',
    nadirPopWhatHead: '昨晚情况',
    nadirPopWhat: (time: string, nadirBpm: number, earlyBpm: number) =>
      `正常恢复时，心率通常在入睡前半段就降到最低。昨晚前半夜约 ${earlyBpm} bpm，直到${time}才降到最低（${nadirBpm} bpm）。`,
    nadirPopWhyHead: '常见原因',
    nadirPopWhy: '常见于晚间高强度训练、晚饭过晚、饮酒，或近期累积疲劳未消。',
    nadirAskCta: '带昨晚睡眠与近期训练去问 AI',
    nadirAskPrompt: (time: string, pct: number, nadirBpm: number, earlyBpm: number) =>
      `昨晚我的夜间心率直到${time}（睡眠进度 ${pct}%）才降到最低（${nadirBpm} bpm），入睡前半段偏高（约 ${earlyBpm} bpm）。请结合当天的运动负荷、晚间活动和我的睡前记录，帮我分析为什么心率降得偏晚，以及今天适不适合上强度。`,
  },
  {
    nadirTrackTag: (time: string, bpm: number) => `${time} · ${bpm} bpm`,
    nadirLatePill: (time: string) => `HR didn't bottom out until ${time}`,
    nadirPopTitle: 'Overnight HR dropped late',
    nadirPopWhatHead: 'Last night',
    nadirPopWhat: (time: string, nadirBpm: number, earlyBpm: number) =>
      `On well-recovered nights, heart rate usually reaches its lowest point in the first half of sleep. Last night it stayed near ${earlyBpm} bpm early on and only reached ${nadirBpm} bpm at ${time}.`,
    nadirPopWhyHead: 'Common causes',
    nadirPopWhy: 'Often follows late workouts, heavy late meals, alcohol, or accumulated fatigue.',
    nadirAskCta: 'Ask AI with sleep & recent training',
    nadirAskPrompt: (time: string, pct: number, nadirBpm: number, earlyBpm: number) =>
      `Last night my heart rate didn't reach its lowest point (${nadirBpm} bpm) until ${time} (${pct}% through sleep), staying elevated early on (~${earlyBpm} bpm). Looking at yesterday's training load, timing, and my bedtime notes, why was overnight HR recovery delayed and should I adjust today's intensity?`,
  },
  {
    nadirTrackTag: (time: string, bpm: number) => `${time} · ${bpm} lpm`,
    nadirLatePill: (time: string) => `La FC no bajó del todo hasta las ${time}`,
    nadirPopTitle: 'La FC nocturna bajó tarde',
    nadirPopWhatHead: 'Anoche',
    nadirPopWhat: (time: string, nadirBpm: number, earlyBpm: number) =>
      `En noches bien recuperadas, la FC suele llegar a su mínimo en la primera mitad. Anoche se mantuvo cerca de ${earlyBpm} lpm al inicio y solo bajó a ${nadirBpm} lpm a las ${time}.`,
    nadirPopWhyHead: 'Causas frecuentes',
    nadirPopWhy: 'Suele ocurrir tras entrenos tardíos, cenas pesadas, alcohol o fatiga acumulada.',
    nadirAskCta: 'Preguntar a la IA con sueño y entrenos',
    nadirAskPrompt: (time: string, pct: number, nadirBpm: number, earlyBpm: number) =>
      `Anoche mi frecuencia cardíaca no alcanzó su mínimo (${nadirBpm} lpm) hasta las ${time} (${pct}% del sueño), manteniéndose alta al inicio (~${earlyBpm} lpm). Con la carga de entrenamiento del día y mis notas nocturnas, ¿por qué se retrasó la recuperación y cómo ajustar hoy?`,
  },
  'components/sleep/sleepSignals',
);

export const useSleepSignalsText = () => useMessages(sleepSignalsMessages);

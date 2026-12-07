import { defineMessages, useMessages } from '../../i18n';

/*
 * 第一封来信（第一次同步完成后寄，一库一封）。后端只给事实码和数，句子在这里按语言写。
 * 只陈述自己的数：不打分、不和别人比、不下结论；没有的那句不写。信里不加编号。
 */
const messages = defineMessages({
  title: '第一封来信',
  read: '读第一封来信',
  opening: '你的数据到了。',
  span: (days: number, date: string) => (days <= 1 ? '这台电脑上现在有 1 天的数据。' : `这台电脑上现在有 ${days} 天的数据，最早到 ${date}。`),
  sports: (count: number, amount: string) => `这段时间记录了 ${count} 次运动${amount ? `，一共 ${amount}` : ''}。`,
  topSport: (name: string, count: number) => `练得最多的是${name}，${count} 次。`,
  and: '、',
  /** 两句写在同一段里，中间要不要空一格。 */
  gap: '',
  group: {
    run: '跑步', ride: '骑行', swim: '游泳', hike: '徒步和步行', strength: '力量训练', mobility: '瑜伽和拉伸',
  },
  sleep: (duration: string, nights: number) => (nights <= 1 ? `最近记下的一晚睡了 ${duration}。` : `最近 28 天平均每晚睡 ${duration}，有 ${nights} 晚的记录。`),
  changesHead: '近 28 天的平均，和更早相比',
  earlier: (value: string) => `更早 ${value}`,
  last: (date: string, what: string, amount: string) => `最近一次运动是 ${date} 的${what}${amount ? `，${amount}` : ''}。`,
  officialOnly: '写这封信的时候只连着官方授权。HRV、血氧、全天压力、训练负荷、骑行等其余运动，还有更早的历史，要连上高级数据才有。',
  compare: '两条连接各能拿到什么',
  askHead: '接着问问 AI',
  askSleep: '看看我最近睡得怎么样',
  askWorkout: (what: string) => `复盘最近一次${what}`,
  askPlan: '帮我排明天',
  askSleepQuestion: '附上了最近几晚的睡眠、恢复读数，还有这几天的运动。请帮我看看最近睡得怎么样：哪一晚和其他几晚不一样，可能是什么原因，今天的安排要不要因此调整。',
  askWorkoutQuestion: (date: string, what: string) => `附上了我 ${date} 的这次${what}、同类的最近几次，以及那一周的睡眠恢复。请复盘这一次：和之前几次比怎么样、强度是否合适、下一次可以怎么安排。`,
}, {
  title: 'Your first letter',
  read: 'Read your first letter',
  opening: 'Your data has arrived.',
  span: (days: number, date: string) => (days <= 1 ? 'This computer now holds 1 day of your data.' : `This computer now holds ${days} days of your data, going back to ${date}.`),
  sports: (count: number, amount: string) => `${count === 1 ? '1 workout is' : `${count} workouts are`} on record${amount ? `: ${amount} in all` : ''}.`,
  topSport: (name: string, count: number) => `Most of them: ${name} (${count}).`,
  and: ', ',
  gap: ' ',
  group: {
    run: 'running', ride: 'cycling', swim: 'swimming', hike: 'hiking and walking', strength: 'strength training', mobility: 'yoga and stretching',
  },
  sleep: (duration: string, nights: number) => (nights <= 1 ? `The one night on record: ${duration} of sleep.` : `Over the last 28 days you slept ${duration} a night on average, from ${nights} nights on record.`),
  changesHead: 'Average of the last 28 days, next to before',
  earlier: (value: string) => `before: ${value}`,
  last: (date: string, what: string, amount: string) => `Your latest workout: ${what} on ${date}${amount ? `, ${amount}` : ''}.`,
  officialOnly: 'When this letter was written, only the official authorization was connected. HRV, blood oxygen, all-day stress, training load, cycling and other workouts, and older history come with Advanced data.',
  compare: 'What each connection brings',
  askHead: 'Ask an AI about it',
  askSleep: 'How have I been sleeping?',
  askWorkout: (what: string) => `Review my latest workout: ${what}`,
  askPlan: 'Plan tomorrow for me',
  askSleepQuestion: 'Attached are my last few nights (sleep and recovery readings) and my workouts from these days. Tell me how I have been sleeping: which night stands out, what might explain it, and whether today should change because of it.',
  askWorkoutQuestion: (date: string, what: string) => `Attached are my workout from ${date} (${what}), the most recent similar ones, and that week’s sleep and recovery. Review it: how does it compare with the earlier ones, was the intensity right, and how should I approach the next one?`,
}, {
  title: 'Tu primera carta',
  read: 'Leer tu primera carta',
  opening: 'Tus datos ya están aquí.',
  span: (days: number, date: string) => (days <= 1 ? 'Este ordenador ya tiene 1 día de datos.' : `Este ordenador ya tiene ${days} días de datos, desde el ${date}.`),
  sports: (count: number, amount: string) => `Se ${count === 1 ? 'registró 1 entrenamiento' : `registraron ${count} entrenamientos`}${amount ? `, con un total de ${amount}` : ''}.`,
  topSport: (name: string, count: number) => `El tipo más frecuente fue ${name} (${count}).`,
  and: ' y ',
  gap: ' ',
  group: {
    run: 'carrera', ride: 'ciclismo', swim: 'natación', hike: 'senderismo y caminatas', strength: 'entrenamiento de fuerza', mobility: 'yoga y estiramientos',
  },
  sleep: (duration: string, nights: number) => (nights <= 1 ? `La noche más reciente registrada: ${duration} de sueño.` : `En los últimos 28 días dormiste una media de ${duration} por noche, según ${nights} noches registradas.`),
  changesHead: 'Media de los últimos 28 días frente al periodo anterior',
  earlier: (value: string) => `antes: ${value}`,
  last: (date: string, what: string, amount: string) => `Tu entrenamiento más reciente fue ${what}, el ${date}${amount ? ` (${amount})` : ''}.`,
  officialOnly: 'Al escribir esta carta, solo estaba conectada la autorización oficial. Para ver la VFC, el oxígeno en sangre, el estrés durante todo el día, la carga de entrenamiento, el ciclismo y otros entrenamientos, y el historial anterior, necesitas conectar Datos avanzados.',
  compare: 'Qué ofrece cada conexión',
  askHead: 'Pregúntale a una IA',
  askSleep: 'Cómo he dormido últimamente',
  askWorkout: (what: string) => `Revisa mi último entrenamiento: ${what}`,
  askPlan: 'Ayúdame a planificar mañana',
  askSleepQuestion: 'He adjuntado mis últimas noches (sueño y datos de recuperación) y los entrenamientos de estos días. Ayúdame a ver cómo he dormido últimamente: qué noche destaca frente a las demás, a qué podría deberse y si debería ajustar lo que haga hoy.',
  askWorkoutQuestion: (date: string, what: string) => `He adjuntado mi entrenamiento del ${date} (${what}), los más recientes de tipo similar y el sueño y la recuperación de esa semana. Revísalo: compáralo con los anteriores, dime si la intensidad fue adecuada y cómo podría plantear el próximo.`,
}, 'components/letters/firstLetter');

export const useFirstLetterText = () => useMessages(messages);

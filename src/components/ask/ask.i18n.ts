import { defineMessages, useMessages } from '../../i18n';

/**
 * 指标卡上的「问 AI」和「比平时高 / 低」（精修批次 6）。问题按这一项属于哪一类配；第一句跟着标记走
 * （比平时高 / 低 / 没有明显变化各一句）。只是帮你开个头，问出去以后还能在总页的输入框里改。
 */
const messages = defineMessages(
  {
    ask: '问 AI',
    askTitle: (label: string) => `问 AI · ${label}`,
    askHint: '选一个问题开个头：会新开一个任务，只带这一项近期的数据，问题已经填好，交出去之前还能改。',
    firstAbove: (label: string) => `${label}最近比平时高，可能代表什么？`,
    firstBelow: (label: string) => `${label}最近比平时低，可能代表什么？`,
    firstUsual: (label: string) => `${label}最近的变化正常吗？`,
    withTraining: (label: string) => `${label}和最近的训练量对得上吗？`,
    withSleep: '顺便看看睡眠',
    sleepWithTraining: '结合训练一起看看睡眠',
    trainingNext: '照这个状态，下周该加量还是减量？',
    bodyFood: (label: string) => `${label}的变化和饮食、训练对得上吗？`,
    workoutHint: '选一个问题开个头：会新开一个任务，带上这次运动和前后几天的数据，问题已经填好，交出去之前还能改。',
    workoutReview: (label: string) => `这次${label}练得怎么样？`,
    workoutRecovery: (label: string) => `这次${label}之后恢复得够吗？`,
    workoutNext: (label: string) => `下一次${label}该怎么安排？`,
    workoutDrift: (pct: string, onsetKm: number | null) =>
      onsetKm != null
        ? `这次跑从第 ${onsetKm} 公里起心率明显上漂（稳态漂移 ${pct}%），请对照当天湿热、起伏坡度、昨晚睡眠和近两周负荷，拆解主要原因并给下一次长距离的配速与补给建议。`
        : `这次跑后半程心率明显上漂（稳态漂移 ${pct}%），请对照当天湿热、起伏坡度、昨晚睡眠和近两周负荷，拆解主要原因并给下一次的配速与补给建议。`,
    workoutCadenceLock: (startKm: number | null, endKm: number | null) =>
      startKm != null && endKm != null
        ? `第 ${startKm === endKm ? startKm : `${startKm}–${endKm}`} 公里心率疑似被步频锁住，帮我剔除这段异常心率后重新评估真实强度，并看看这次训练整体表现。`
        : `这次有片段心率疑似被步频锁住，帮我剔除异常段后重新评估真实强度，并看看这次训练整体表现。`,
    workoutIntervalFade: (pct: string) => `这堂间歇课后半组配速掉了 ${pct}%，帮我结合近期恢复状态和起跑配速，判断是前面冲太快还是累积疲劳，下次怎么调整。`,
    signalDriftBadge: (pct: string, onsetKm: number | null) =>
      onsetKm != null ? `第 ${onsetKm} 公里起心率漂移 ${pct}%` : `心率漂移 ${pct}%`,
    signalCadenceBadge: '疑似步频锁',
    signalFadeBadge: (pct: string) => `后半组掉速 ${pct}%`,
    signalAskAction: '问 AI 原因',
    sleepHint: '选一个问题开个头：会新开一个任务，带上这一晚和之前两周的睡眠、恢复，问题已经填好，交出去之前还能改。',
    sleepNight: '这一晚睡得怎么样？',
    sleepRecovery: '睡了这一晚，身体恢复过来了吗？',
    above: (delta: string) => `比平时高 ${delta}`,
    below: (delta: string) => `比平时低 ${delta}`,
    baselineHint: (median: string, days: number) => `和你自己比：前 ${days} 天的中位数是 ${median}。不是诊断。`,
    usualWord: '平时',
    usualRange: (range: string) => `常态 ${range}`,
    usualHint: (range: string, days: number) => `只和你自己比：之前 ${days} 天里，中间八成的日子落在 ${range}。不是诊断。`,
    longTermHint: (range: string, since: string, days: number, recent: string) =>
      `你的长期常态：自 ${since} 年起有读数的 ${days} 天里，中间八成落在 ${range}${recent ? `；近 90 天是 ${recent}` : ''}。只和你自己比，不是诊断。`,
  },
  {
    ask: 'Ask AI',
    askTitle: (label: string) => `Ask AI · ${label}`,
    askHint: 'Pick a question to start with: it opens a new task with just this metric’s recent data and the question filled in. You can still edit it before sending.',
    firstAbove: (label: string) => `${label} has been higher than usual lately. What might it mean?`,
    firstBelow: (label: string) => `${label} has been lower than usual lately. What might it mean?`,
    firstUsual: (label: string) => `Is the recent change in ${label} normal?`,
    withTraining: (label: string) => `Does ${label} line up with my recent training load?`,
    withSleep: 'Look at my sleep too',
    sleepWithTraining: 'Look at my sleep together with training',
    trainingNext: 'In this state, should next week go up or down?',
    bodyFood: (label: string) => `Does the change in ${label} match my food and training?`,
    workoutHint: 'Pick a question to start: it opens a new task with this workout and the days around it, with the question filled in. You can still edit it before sending.',
    workoutReview: (label: string) => `How did this ${label} go?`,
    workoutRecovery: (label: string) => `Did I recover enough after this ${label}?`,
    workoutNext: (label: string) => `How should I plan my next ${label}?`,
    workoutDrift: (pct: string, onsetKm: number | null) =>
      onsetKm != null
        ? `Heart rate drifted noticeably from km ${onsetKm} onward (${pct}% steady drift). Compare heat/humidity, hills, last night’s sleep, and recent load to explain why and suggest pacing or fueling tweaks for next time.`
        : `Heart rate drifted noticeably in the second half (${pct}% steady drift). Compare heat/humidity, hills, last night’s sleep, and recent load to explain why and suggest pacing or fueling tweaks for next time.`,
    workoutCadenceLock: (startKm: number | null, endKm: number | null) =>
      startKm != null && endKm != null
        ? `Heart rate around km ${startKm === endKm ? startKm : `${startKm}–${endKm}`} looks like optical cadence lock. Re-evaluate the true effort without that stretch and review how the run went overall.`
        : `Part of the heart rate looks like optical cadence lock. Re-evaluate the true effort without that stretch and review how the run went overall.`,
    workoutIntervalFade: (pct: string) => `Later interval reps faded by ${pct}%. Looking at my opening pace and recent recovery, was it going out too fast or accumulated fatigue—and how should I pace next time?`,
    signalDriftBadge: (pct: string, onsetKm: number | null) =>
      onsetKm != null ? `HR drift ${pct}% from km ${onsetKm}` : `HR drift ${pct}%`,
    signalCadenceBadge: 'Possible cadence lock',
    signalFadeBadge: (pct: string) => `Late reps faded ${pct}%`,
    signalAskAction: 'Ask AI why',
    sleepHint: 'Pick a question to start: it opens a new task with this night and the two weeks of sleep and recovery before it, with the question filled in. You can still edit it before sending.',
    sleepNight: 'How did I sleep this night?',
    sleepRecovery: 'Did this night of sleep get me recovered?',
    above: (delta: string) => `Above usual by ${delta}`,
    below: (delta: string) => `Below usual by ${delta}`,
    baselineHint: (median: string, days: number) => `Compared with you: the median of the previous ${days} days is ${median}. Not a diagnosis.`,
    usualWord: 'As usual',
    usualRange: (range: string) => `Usual ${range}`,
    usualHint: (range: string, days: number) => `Compared only with you: over the previous ${days} days, the middle 80% of days fell within ${range}. Not a diagnosis.`,
    longTermHint: (range: string, since: string, days: number, recent: string) =>
      `Your long-term norm: across ${days} days with readings since ${since}, the middle 80% fell within ${range}${recent ? `; the last 90 days were ${recent}` : ''}. Compared only with you, not a diagnosis.`,
  },
  {
    ask: 'Preguntar a la IA',
    askTitle: (label: string) => `Preguntar a la IA · ${label}`,
    askHint: 'Elige una pregunta para empezar: abre una tarea nueva solo con los datos recientes de esta métrica y la pregunta escrita. Puedes cambiarla antes de enviar.',
    firstAbove: (label: string) => `${label} está más alto de lo habitual. ¿Qué puede significar?`,
    firstBelow: (label: string) => `${label} está más bajo de lo habitual. ¿Qué puede significar?`,
    firstUsual: (label: string) => `¿Es normal el cambio reciente de ${label}?`,
    withTraining: (label: string) => `¿Encaja ${label} con mi carga de entrenamiento reciente?`,
    withSleep: 'Mirar también mi sueño',
    sleepWithTraining: 'Mirar mi sueño junto con el entrenamiento',
    trainingNext: 'En este estado, ¿la próxima semana debería subir o bajar?',
    bodyFood: (label: string) => `¿El cambio de ${label} encaja con mi alimentación y entrenamiento?`,
    workoutHint: 'Elige una pregunta para empezar: abre una tarea nueva con este entrenamiento y los días de alrededor, con la pregunta ya escrita. Puedes editarla antes de enviarla.',
    workoutReview: (label: string) => `¿Qué tal fue este ${label}?`,
    workoutRecovery: (label: string) => `¿Me recuperé lo suficiente después de este ${label}?`,
    workoutNext: (label: string) => `¿Cómo planifico mi próximo ${label}?`,
    workoutDrift: (pct: string, onsetKm: number | null) =>
      onsetKm != null
        ? `La FC subió con claridad desde el km ${onsetKm} (deriva estable de ${pct}%). Contrasta calor/humedad, desnivel, sueño y carga reciente para explicar la causa y ajustar ritmo o hidratación.`
        : `La FC subió con claridad en la segunda mitad (deriva estable de ${pct}%). Contrasta calor/humedad, desnivel, sueño y carga reciente para explicar la causa y ajustar ritmo o hidratación.`,
    workoutCadenceLock: (startKm: number | null, endKm: number | null) =>
      startKm != null && endKm != null
        ? `La FC cerca del km ${startKm === endKm ? startKm : `${startKm}–${endKm}`} parece bloqueo de cadencia. Reevalúa el esfuerzo real sin ese tramo.`
        : `Parte de la FC parece bloqueo de cadencia. Reevalúa el esfuerzo real sin ese tramo.`,
    workoutIntervalFade: (pct: string) => `Las últimas series cayeron un ${pct}%. Con mi ritmo inicial y recuperación reciente, ¿salí demasiado rápido o hay fatiga acumulada?`,
    signalDriftBadge: (pct: string, onsetKm: number | null) =>
      onsetKm != null ? `Deriva FC ${pct}% desde km ${onsetKm}` : `Deriva FC ${pct}%`,
    signalCadenceBadge: 'Posible bloqueo de cadencia',
    signalFadeBadge: (pct: string) => `Series finales −${pct}%`,
    signalAskAction: 'Preguntar a IA',
    sleepHint: 'Elige una pregunta para empezar: abre una tarea nueva con esta noche y las dos semanas de sueño y recuperación anteriores, con la pregunta ya escrita. Puedes editarla antes de enviarla.',
    sleepNight: '¿Qué tal dormí esta noche?',
    sleepRecovery: '¿Me recuperé con esta noche de sueño?',
    above: (delta: string) => `Por encima de lo habitual: ${delta}`,
    below: (delta: string) => `Por debajo de lo habitual: ${delta}`,
    baselineHint: (median: string, days: number) => `Comparado contigo: la mediana de los ${days} días anteriores es ${median}. No es un diagnóstico.`,
    usualWord: 'Como siempre',
    usualRange: (range: string) => `Habitual ${range}`,
    usualHint: (range: string, days: number) => `Comparado solo contigo: en los ${days} días anteriores, el 80 % central de los días quedó entre ${range}. No es un diagnóstico.`,
    longTermHint: (range: string, since: string, days: number, recent: string) =>
      `Tu norma a largo plazo: en ${days} días con lecturas desde ${since}, el 80 % central quedó entre ${range}${recent ? `; los últimos 90 días, ${recent}` : ''}. Comparado solo contigo, no es un diagnóstico.`,
  },
  'components/ask/ask',
);

export const useAskText = () => useMessages(messages);

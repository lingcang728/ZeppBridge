import { defineMessages, useMessages } from '../../i18n';

export const planReconcileMessages = defineMessages(
  {
    recentTitle: '上周执行对账',
    recentSubtitle: (done: number, total: number) => `已自动对齐上周实跑记录 · 完成 ${done}/${total}`,
    colDate: '日期',
    colWorkout: '计划课表',
    colTarget: '目标心率',
    colActual: '实跑均心率',
    colDelta: '偏差',
    statusOnTarget: '达标',
    statusTooHard: (bpm: number) => `+${bpm} bpm`,
    statusTooEasy: (bpm: number) => `−${Math.abs(bpm)} bpm`,
    statusMissed: '未跑',
    statusDone: '已完成',
    statusUpcoming: '待执行',
    greyZoneHint: '轻松跑平均心率超出目标上限（落入灰区）',
    alertGreyZone: (count: number, bpm: number | null) =>
      bpm ? `${count} 次轻松跑超出心率上限（均 +${bpm} bpm）` : `${count} 次轻松跑跑进灰区`,
    alertTooHard: (count: number, bpm: number | null) =>
      bpm ? `${count} 次训练超出目标心率（均 +${bpm} bpm）` : `${count} 次训练强度偏高`,
    askAdjustCta: '让 AI 重调下周',
    askAdjustPrompt: (done: number, total: number, detail: string) =>
      `上周训练计划完成了 ${done}/${total} 节，执行对账发现：${detail}。请结合我近 14 天的实际跑步心率、睡眠与恢复状态，分析为什么强度跑偏，并帮我重新调整下一周的课表目标区间。`,
    openWorkout: '查看实跑详情',
  },
  {
    recentTitle: 'Last week reconciliation',
    recentSubtitle: (done: number, total: number) => `Matched with last week’s actual runs · ${done}/${total} completed`,
    colDate: 'Date',
    colWorkout: 'Planned',
    colTarget: 'Target HR',
    colActual: 'Actual HR',
    colDelta: 'Delta',
    statusOnTarget: 'On target',
    statusTooHard: (bpm: number) => `+${bpm} bpm`,
    statusTooEasy: (bpm: number) => `−${Math.abs(bpm)} bpm`,
    statusMissed: 'Missed',
    statusDone: 'Done',
    statusUpcoming: 'Upcoming',
    greyZoneHint: 'Easy run averaged above its HR ceiling (drifted into grey zone)',
    alertGreyZone: (count: number, bpm: number | null) =>
      bpm ? `${count} easy run${count > 1 ? 's' : ''} above HR cap (avg +${bpm} bpm)` : `${count} easy run${count > 1 ? 's' : ''} drifted into grey zone`,
    alertTooHard: (count: number, bpm: number | null) =>
      bpm ? `${count} session${count > 1 ? 's' : ''} above target HR (avg +${bpm} bpm)` : `${count} session${count > 1 ? 's' : ''} exceeded HR target`,
    askAdjustCta: 'Ask AI to adjust',
    askAdjustPrompt: (done: number, total: number, detail: string) =>
      `Last week I completed ${done}/${total} planned workouts; reconciliation shows: ${detail}. Looking at my last 14 days of runs, sleep, and recovery, why did intensity drift above target and how should next week's zones be adjusted?`,
    openWorkout: 'Open workout',
  },
  {
    recentTitle: 'Balance de la semana pasada',
    recentSubtitle: (done: number, total: number) => `Alineado automáticamente con tus carreras · ${done}/${total} hechas`,
    colDate: 'Fecha',
    colWorkout: 'Plan',
    colTarget: 'FC objetivo',
    colActual: 'FC real',
    colDelta: 'Desviación',
    statusOnTarget: 'En rango',
    statusTooHard: (bpm: number) => `+${bpm} lpm`,
    statusTooEasy: (bpm: number) => `−${Math.abs(bpm)} lpm`,
    statusMissed: 'Sin hacer',
    statusDone: 'Hecha',
    statusUpcoming: 'Pendiente',
    greyZoneHint: 'Rodaje suave por encima del techo de FC (zona gris)',
    alertGreyZone: (count: number, bpm: number | null) =>
      bpm ? `${count} rodaje${count > 1 ? 's' : ''} suave${count > 1 ? 's' : ''} sobre el límite (+${bpm} lpm)` : `${count} rodaje${count > 1 ? 's' : ''} en zona gris`,
    alertTooHard: (count: number, bpm: number | null) =>
      bpm ? `${count} sesión${count > 1 ? 'es' : ''} por encima (+${bpm} lpm)` : `${count} sesión${count > 1 ? 'es' : ''} sobre el objetivo`,
    askAdjustCta: 'Ajustar con IA',
    askAdjustPrompt: (done: number, total: number, detail: string) =>
      `La semana pasada completé ${done}/${total} sesiones del plan; el balance muestra: ${detail}. Con mis últimos 14 días de entrenamientos, sueño y recuperación, ¿por qué se desvió la intensidad y cómo ajusto la próxima semana?`,
    openWorkout: 'Abrir sesión',
  },
  'components/plan/reconcile',
);

export const usePlanReconcileText = () => useMessages(planReconcileMessages);

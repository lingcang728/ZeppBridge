import { defineMessages } from '../../i18n';

export const deviceRecordsMessages = defineMessages(
  {
    title: '用它记下的', workouts: '运动次数', hours: '运动小时', nights: '睡眠晚数', days: '有记录的天数',
    perWeek: '每周', perMonth: '每月', byWorkout: '运动', bySleep: '睡眠', sports: '练得最多的', failed: '记录没读出来，稍后再打开这一页。',
  },
  {
    title: 'Recorded with it', workouts: 'Workouts', hours: 'Workout hours', nights: 'Nights of sleep', days: 'Days with records',
    perWeek: 'Per week', perMonth: 'Per month', byWorkout: 'Workouts', bySleep: 'Sleep', sports: 'Most trained', failed: 'Could not read the records. Open this page again later.',
  },
  {
    title: 'Registrado con él', workouts: 'Entrenamientos', hours: 'Horas de ejercicio', nights: 'Noches de sueño', days: 'Días con registros',
    perWeek: 'Por semana', perMonth: 'Por mes', byWorkout: 'Entrenamientos', bySleep: 'Sueño', sports: 'Lo más practicado', failed: 'No se pudieron leer los registros. Vuelve a abrir esta página más tarde.',
  },
  'components/device/deviceRecords',
);

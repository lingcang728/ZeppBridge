import { defineMessages } from '../../i18n';

/* 云端改掉一晚睡眠之后，换回改之前的记录。 */
export const sleepVersionsMessages = defineMessages(
  {
    back: '换回之前的记录',
    forward: '换回最新记录',
    listTitle: '这一晚的记录',
    current: '正在用',
    latest: '云端最新',
    use: '用这份',
    score: (n: number) => `评分 ${n}`,
    close: '关闭',
    failed: '没换成',
  },
  {
    back: 'Restore earlier record',
    forward: 'Restore latest record',
    listTitle: 'Records for this night',
    current: 'In use',
    latest: 'Latest from Zepp',
    use: 'Use this',
    score: (n: number) => `Score ${n}`,
    close: 'Close',
    failed: 'Could not switch',
  },
  {
    back: 'Recuperar el registro anterior',
    forward: 'Recuperar el registro más reciente',
    listTitle: 'Registros de esta noche',
    current: 'En uso',
    latest: 'Último de Zepp',
    use: 'Usar este',
    score: (n: number) => `Puntuación ${n}`,
    close: 'Cerrar',
    failed: 'No se pudo cambiar',
  },
  'components/sleep/sleepVersions',
);

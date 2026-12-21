import { defineMessages } from '../../i18n';

/* 误判的小睡与睡眠：隐藏、放回、已隐藏的列表。 */
export const hiddenNapsMessages = defineMessages(
  {
    hide: '不是小睡',
    hideSleep: '不是睡眠',
    hideHint: '隐藏这一段：不进统计、不交给 AI、不进导出，随时能放回',
    restore: '放回',
    hidden: '已隐藏',
    listTitle: '已隐藏的睡眠',
    close: '关闭',
    failed: '没改成',
  },
  {
    hide: 'Not a nap',
    hideSleep: 'Not sleep',
    hideHint: 'Hide it: left out of stats, AI hand-offs and exports. You can put it back any time',
    restore: 'Put back',
    hidden: 'Hidden',
    listTitle: 'Hidden sleep',
    close: 'Close',
    failed: 'Could not change that',
  },
  {
    hide: 'No es una siesta',
    hideSleep: 'No es sueño',
    hideHint: 'Ocultarla: no cuenta en las estadísticas, la IA ni las exportaciones. Puedes recuperarla cuando quieras',
    restore: 'Recuperar',
    hidden: 'Ocultas',
    listTitle: 'Sueño oculto',
    close: 'Cerrar',
    failed: 'No se pudo cambiar',
  },
  'components/sleep/hiddenNaps',
);

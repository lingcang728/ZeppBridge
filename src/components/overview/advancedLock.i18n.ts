import { defineMessages } from '../../i18n';

/* 首页灰态卡上的一句：只连官方授权时，官方给不了的指标。 */
export const advancedLockMessages = defineMessages(
  { lock: '连上高级数据后显示', aria: (label: string) => `${label}：连上高级数据后显示，去连接` },
  { lock: 'Shows once Advanced data is connected', aria: (label: string) => `${label}: shows once Advanced data is connected. Go connect` },
  { lock: 'Se muestra al conectar Datos avanzados', aria: (label: string) => `${label}: se muestra al conectar Datos avanzados. Conectar` },
  'components/overview/advancedLock',
);

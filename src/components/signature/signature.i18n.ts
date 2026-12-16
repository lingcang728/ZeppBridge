import { defineMessages, useMessages } from '../../i18n';

/** 作者落款旁边的那一句话：设置页底部和信匣底部共用。 */
const messages = defineMessages(
  { motto: '致那些你想留住的时光' },
  { motto: 'For the days you want to keep.' },
  { motto: 'Para los días que quieres guardar.' },
  'components/signature/signature',
);

export const useSignatureText = () => useMessages(messages);

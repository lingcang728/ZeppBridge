import { defineMessages } from '../../../i18n';

/** 设置 › Beta 实验室（2026-11-10，计划 C1）：顶替原来「反馈问题」卡的位置（反馈现在在信匣里写信）。 */
export const labsMessages = defineMessages(
  {
    cardTitle: 'Beta 实验室',
    summary: '还在试的功能，默认关着',
    lead: '这里的东西都是实验性的：可能会改、可能会撤掉。出了问题在信匣里写信告诉作者。',
  },
  {
    cardTitle: 'Beta lab',
    summary: 'Features still being tried out, off by default',
    lead: 'Everything here is experimental: it may change or be removed. If something breaks, write to the author from the letter box.',
  },
  {
    cardTitle: 'Laboratorio beta',
    summary: 'Funciones en prueba, desactivadas por defecto',
    lead: 'Todo aquí es experimental: puede cambiar o desaparecer. Si algo falla, escríbele al autor desde el buzón.',
  },
  'views/settings/sections/labs',
);

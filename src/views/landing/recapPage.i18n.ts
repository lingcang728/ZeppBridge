import { defineMessages } from '../../i18n';

/* 官网的年度回顾页（/year-in-review）。 */
export const recapPageMessages = defineMessages(
  {
    title: (year: number) => `你的 ${year}，一张张翻开看`,
    lead: 'ZeppBridge 把一年的 Amazfit / Zepp 数据做成一叠牌：去过哪里、动了多少、最远的一次，还有你是哪一种人。',
    local: '全部在你自己的电脑上算，不上传。',
    get: '下载，看自己的',
    sample: '牌里是虚构的数据',
    documentTitle: (year: number) => `年度回顾 ${year} · ZeppBridge`,
  },
  {
    title: (year: number) => `Your ${year}, one card at a time`,
    lead: 'ZeppBridge turns a year of Amazfit / Zepp data into a deck of cards: where you went, how much you moved, your longest day, and what kind of mover you are.',
    local: 'Worked out on your own computer. Nothing is uploaded.',
    get: 'Download and see yours',
    sample: 'These cards use made-up data',
    documentTitle: (year: number) => `Year in review ${year} · ZeppBridge`,
  },
  {
    title: (year: number) => `Tu ${year}, carta a carta`,
    lead: 'ZeppBridge convierte un año de datos de Amazfit / Zepp en una baraja: dónde estuviste, cuánto te moviste, tu día más largo y cómo eres al moverte.',
    local: 'Se calcula en tu propio ordenador. No se sube nada.',
    get: 'Descarga y mira el tuyo',
    sample: 'Estas cartas usan datos inventados',
    documentTitle: (year: number) => `Resumen del año ${year} · ZeppBridge`,
  },
  'views/landing/recapPage',
);

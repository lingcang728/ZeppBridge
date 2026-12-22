import { defineMessages } from '../../i18n';
import type { Sport } from '../../lib/cards/hands/sport';
import type { DayPart } from '../../lib/recap/view';

const zh = {
  name: '年度回顾',
  title: (next: number) => `${next} 见`,
  range: (from: string, to: string) => `${from} – ${to}`,
  invite: (year: number) => `你的 ${year} 年`,
  inviteSub: '做成了一叠牌，一张张翻开看',
  dismiss: '不再显示',
  open: '翻开第一张',
  next: '下一张',
  previous: '上一张',
  again: '从头再看',
  cardOf: (index: number, total: number) => `第 ${index} 张，共 ${total} 张`,
  empty: (year: number) => `${year} 年没有数据`,
  drawing: '正在发牌…',

  places: '去过的地方',
  placeUnit: (_one: boolean) => '个地方',
  tracks: (n: string) => `${n} 条轨迹`,
  distance: '总距离',
  ascent: '爬升',
  calories: '消耗',

  numbers: '这一年动了',
  workouts: '次运动',
  moving: '在动',
  activeDays: '天有运动',
  sports: '种运动',

  everyDay: '每一天',
  bestStreak: (days: number) => `最长连着动了 ${days} 天`,

  records: '这一年之最',
  longestOf: { run: '最长一跑', ride: '最长一骑', swim: '最长一游', hike: '最长一走', strength: '最长一练', mobility: '最长一练', other: '最远一次' } as Record<Sport, string>,
  longestTime: '时间最长',
  mostAscent: '爬得最高',
  bestSteps: '步数最多的一天',
  stepsUnit: '步',

  body: '不运动的时候',
  steps: '步',
  avgNight: '平均每晚',
  restingHr: '静息心率',
  dataDays: '天戴着表',

  partTitle: { dawn: '你是晨行者', morning: '你是上午派', noon: '你是午间派', evening: '你是傍晚派', night: '你是夜行者', midnight: '你是午夜派' } as Record<DayPart, string>,
  partLine: (share: string, from: string, to: string) => `${share}的运动在 ${from} 到 ${to} 之间开始`,

  sport: { run: '跑步', ride: '骑行', swim: '游泳', hike: '徒步和步行', strength: '力量', mobility: '拉伸', other: '其他' } as Record<Sport, string>,

  save: '存成图片',
  saving: '正在存…',
  saved: '已存到图片文件夹',
  openFolder: '打开文件夹',
  copy: '复制图片',
  copied: '已复制',
  copyFailed: '没能复制，试试存成图片',
  file: (year: number) => `ZeppBridge ${year} 年度回顾`,
};

const en: typeof zh = {
  name: 'Year in review',
  title: (next) => `See you in ${next}`,
  range: (from, to) => `${from} – ${to}`,
  invite: (year) => `Your ${year}`,
  inviteSub: 'A deck of cards, one for each part of your year',
  dismiss: 'Don’t show again',
  open: 'Deal the first card',
  next: 'Next card',
  previous: 'Previous card',
  again: 'Start over',
  cardOf: (index, total) => `Card ${index} of ${total}`,
  empty: (year) => `No data for ${year}`,
  drawing: 'Dealing…',

  places: 'Where you went',
  placeUnit: (one) => (one ? 'place' : 'places'),
  tracks: (n) => `${n} GPS tracks`,
  distance: 'Total distance',
  ascent: 'Climbed',
  calories: 'Burned',

  numbers: 'You moved',
  workouts: 'workouts',
  moving: 'moving',
  activeDays: 'active days',
  sports: 'sports',

  everyDay: 'Every day',
  bestStreak: (days) => `${days} days in a row at best`,

  records: 'Your biggest days',
  longestOf: { run: 'Longest run', ride: 'Longest ride', swim: 'Longest swim', hike: 'Longest hike', strength: 'Longest session', mobility: 'Longest session', other: 'Farthest' },
  longestTime: 'Longest time',
  mostAscent: 'Biggest climb',
  bestSteps: 'Most steps in a day',
  stepsUnit: 'steps',

  body: 'The rest of the time',
  steps: 'steps',
  avgNight: 'average night',
  restingHr: 'resting heart rate',
  dataDays: 'days tracked',

  partTitle: { dawn: 'You are a dawn mover', morning: 'You are a morning mover', noon: 'You are a midday mover', evening: 'You are an evening mover', night: 'You are a night mover', midnight: 'You are a midnight mover' },
  partLine: (share, from, to) => `${share} of workouts started between ${from} and ${to}`,

  sport: { run: 'Running', ride: 'Cycling', swim: 'Swimming', hike: 'Hiking and walking', strength: 'Strength', mobility: 'Mobility', other: 'Other' },

  save: 'Save image',
  saving: 'Saving…',
  saved: 'Saved to Pictures',
  openFolder: 'Open folder',
  copy: 'Copy image',
  copied: 'Copied',
  copyFailed: 'Couldn’t copy. Try saving the image.',
  file: (year) => `ZeppBridge ${year} in review`,
};

const es: typeof zh = {
  name: 'Resumen del año',
  title: (next) => `Nos vemos en ${next}`,
  range: (from, to) => `${from} – ${to}`,
  invite: (year) => `Tu ${year}`,
  inviteSub: 'Una baraja, una carta por cada parte de tu año',
  dismiss: 'No volver a mostrar',
  open: 'Repartir la primera carta',
  next: 'Carta siguiente',
  previous: 'Carta anterior',
  again: 'Empezar de nuevo',
  cardOf: (index, total) => `Carta ${index} de ${total}`,
  empty: (year) => `Sin datos de ${year}`,
  drawing: 'Repartiendo…',

  places: 'Dónde estuviste',
  placeUnit: (one) => (one ? 'lugar' : 'lugares'),
  tracks: (n) => `${n} rutas GPS`,
  distance: 'Distancia total',
  ascent: 'Desnivel',
  calories: 'Gastadas',

  numbers: 'Te moviste',
  workouts: 'entrenamientos',
  moving: 'en movimiento',
  activeDays: 'días activos',
  sports: 'deportes',

  everyDay: 'Cada día',
  bestStreak: (days) => `${days} días seguidos como máximo`,

  records: 'Tus mejores días',
  longestOf: { run: 'Carrera más larga', ride: 'Ruta en bici más larga', swim: 'Nado más largo', hike: 'Caminata más larga', strength: 'Sesión más larga', mobility: 'Sesión más larga', other: 'Más lejos' },
  longestTime: 'Más tiempo',
  mostAscent: 'Mayor desnivel',
  bestSteps: 'Más pasos en un día',
  stepsUnit: 'pasos',

  body: 'El resto del tiempo',
  steps: 'pasos',
  avgNight: 'noche media',
  restingHr: 'pulso en reposo',
  dataDays: 'días registrados',

  partTitle: { dawn: 'Te mueves al amanecer', morning: 'Te mueves por la mañana', noon: 'Te mueves al mediodía', evening: 'Te mueves por la tarde', night: 'Te mueves de noche', midnight: 'Te mueves de madrugada' },
  partLine: (share, from, to) => `${share} de los entrenamientos empezaron entre ${from} y ${to}`,

  sport: { run: 'Carrera', ride: 'Ciclismo', swim: 'Natación', hike: 'Senderismo y caminata', strength: 'Fuerza', mobility: 'Movilidad', other: 'Otros' },

  save: 'Guardar imagen',
  saving: 'Guardando…',
  saved: 'Guardada en Imágenes',
  openFolder: 'Abrir carpeta',
  copy: 'Copiar imagen',
  copied: 'Copiada',
  copyFailed: 'No se pudo copiar. Prueba a guardar la imagen.',
  file: (year) => `ZeppBridge resumen ${year}`,
};

export const recapMessages = defineMessages(zh, en, es, 'components/recap/recap');
export type RecapText = typeof zh;

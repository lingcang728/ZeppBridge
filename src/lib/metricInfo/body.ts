import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·体重体成分与饮食域（D6）。
 *
 * 来源事实（docs/reference/official-api-facts.zh-CN.md §3）：官方授权会同步体重（含 BMI 与身高资料值）；
 * 体脂率等体成分字段只有「高级数据」的体脂秤，官方 bodyComps 标 [Upcoming] 未开通；
 * 饮食是 Zepp App 手动记录，官方 nutrition 同样未开通。
 */

const messages = defineMessages(
  {
    weightWhat: '每次上秤的体重。',
    weightHow: 'Zepp 里的称重记录，加上你在这里记的。',
    bmiWhat: '体重和身高的比，kg/m²。',
    bmiHow: '体重 ÷ 身高的平方，跟着称重记录一起同步。',
    body_fat_rateWhat: '脂肪占体重多少，%。',
    body_fat_rateHow: '体脂秤测的，通过「高级数据」同步。',
    muscle_massWhat: '身上的肌肉有多重。',
    muscle_massHow: '体脂秤测的，通过「高级数据」同步。',
    body_water_rateWhat: '水分占体重多少，%。',
    body_water_rateHow: '体脂秤测的，通过「高级数据」同步。',
    bone_massWhat: '骨头有多重。',
    bone_massHow: '体脂秤测的，通过「高级数据」同步。',
    visceral_fatWhat: '内脏周围的脂肪，分 1–30 级。',
    visceral_fatHow: '体脂秤测的，通过「高级数据」同步。',
    bmrWhat: '躺着不动，一天也要用掉的热量。',
    bmrHow: '体脂秤测的，通过「高级数据」同步。',
    heightWhat: '你在 Zepp 里填的身高。',
    heightHow: '跟着称重记录一起同步。',
    intake_caloriesWhat: '当天吃了多少热量。',
    intake_caloriesHow: '你在 Zepp 和这里记的每一餐，加在一起。',
    intake_protein_gWhat: '当天吃了多少蛋白质，克。',
    intake_protein_gHow: '你在 Zepp 和这里记的每一餐，加在一起。',
    intake_fat_gWhat: '当天吃了多少脂肪，克。',
    intake_fat_gHow: '你在 Zepp 和这里记的每一餐，加在一起。',
    intake_carbs_gWhat: '当天吃了多少碳水，克。',
    intake_carbs_gHow: '你在 Zepp 和这里记的每一餐，加在一起。',
  },
  {
    weightWhat: 'Your weight at each weigh-in.',
    weightHow: 'Weigh-ins from Zepp, plus the ones you log here.',
    bmiWhat: 'Weight relative to height, in kg/m².',
    bmiHow: 'Weight ÷ height squared, synced with each weigh-in.',
    body_fat_rateWhat: 'Fat as a share of your weight, in %.',
    body_fat_rateHow: 'Measured by a body-composition scale, synced through advanced data.',
    muscle_massWhat: 'How much your muscle weighs.',
    muscle_massHow: 'Measured by a body-composition scale, synced through advanced data.',
    body_water_rateWhat: 'Water as a share of your weight, in %.',
    body_water_rateHow: 'Measured by a body-composition scale, synced through advanced data.',
    bone_massWhat: 'How much your bones weigh.',
    bone_massHow: 'Measured by a body-composition scale, synced through advanced data.',
    visceral_fatWhat: 'Fat around the internal organs, graded 1–30.',
    visceral_fatHow: 'Measured by a body-composition scale, synced through advanced data.',
    bmrWhat: 'Calories your body uses in a day at complete rest.',
    bmrHow: 'Measured by a body-composition scale, synced through advanced data.',
    heightWhat: 'The height you entered in Zepp.',
    heightHow: 'Synced with each weigh-in.',
    intake_caloriesWhat: 'Calories eaten that day.',
    intake_caloriesHow: 'Every meal logged in Zepp and here, added up.',
    intake_protein_gWhat: 'Protein eaten that day, in grams.',
    intake_protein_gHow: 'Every meal logged in Zepp and here, added up.',
    intake_fat_gWhat: 'Fat eaten that day, in grams.',
    intake_fat_gHow: 'Every meal logged in Zepp and here, added up.',
    intake_carbs_gWhat: 'Carbs eaten that day, in grams.',
    intake_carbs_gHow: 'Every meal logged in Zepp and here, added up.',
  },
  {
    weightWhat: 'Tu peso en cada pesaje.',
    weightHow: 'Los pesajes de Zepp y los que anotas aquí.',
    bmiWhat: 'El peso en relación con la altura, en kg/m².',
    bmiHow: 'Peso ÷ altura al cuadrado; llega con cada pesaje.',
    body_fat_rateWhat: 'La parte del peso que es grasa, en %.',
    body_fat_rateHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    muscle_massWhat: 'Lo que pesan tus músculos.',
    muscle_massHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    body_water_rateWhat: 'La parte del peso que es agua, en %.',
    body_water_rateHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    bone_massWhat: 'Lo que pesan tus huesos.',
    bone_massHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    visceral_fatWhat: 'La grasa que rodea los órganos, en niveles del 1 al 30.',
    visceral_fatHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    bmrWhat: 'Las calorías que gasta el cuerpo en un día de reposo total.',
    bmrHow: 'Lo mide una báscula de composición corporal; llega por los datos avanzados.',
    heightWhat: 'La altura que pusiste en Zepp.',
    heightHow: 'Llega con cada pesaje.',
    intake_caloriesWhat: 'Las calorías ingeridas ese día.',
    intake_caloriesHow: 'La suma de todas las comidas anotadas en Zepp y aquí.',
    intake_protein_gWhat: 'La proteína ingerida ese día, en gramos.',
    intake_protein_gHow: 'La suma de todas las comidas anotadas en Zepp y aquí.',
    intake_fat_gWhat: 'La grasa ingerida ese día, en gramos.',
    intake_fat_gHow: 'La suma de todas las comidas anotadas en Zepp y aquí.',
    intake_carbs_gWhat: 'Los carbohidratos ingeridos ese día, en gramos.',
    intake_carbs_gHow: 'La suma de todas las comidas anotadas en Zepp y aquí.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'lib/metricInfo/body',
);

export const BODY_METRICS = [
  'weight',
  'bmi',
  'body_fat_rate',
  'muscle_mass',
  'body_water_rate',
  'bone_mass',
  'visceral_fat',
  'bmr',
  'height',
  'intake_calories',
  'intake_protein_g',
  'intake_fat_g',
  'intake_carbs_g',
] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const bodyInfo = (metric: string): { what: string; how: string } | null => {
  if (!(BODY_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return {
    what: t[`${metric}What`],
    how: t[`${metric}How`],
  };
};

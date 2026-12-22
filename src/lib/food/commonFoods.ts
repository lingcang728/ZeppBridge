/**
 * 常见食材每 100 克的营养，离线可用，自己搭菜谱时用。
 *
 * 数值取自美国农业部 FoodData Central 的 SR Legacy（CC0），`fdcId` 是那边的编号；没有读数的写 `null`。
 * 牛奶、豆浆这类也按克。名字在 commonFoods.i18n.ts。
 */
import type { NutrientKey } from '../../types/food';

export type CommonFoodKey = keyof typeof PER_100G;

/** `[fdcId, 热量 kcal, 蛋白质 g, 脂肪 g, 碳水 g, 膳食纤维 g]` */
const PER_100G = {
  rice: [168930, 130, 2.38, 0.21, 28.59, null],
  brownRice: [168875, 112, 2.32, 0.83, 23.51, 1.8],
  noodles: [169732, 138, 4.54, 2.07, 25.16, 1.2],
  riceNoodles: [168914, 108, 1.79, 0.2, 24.01, 1],
  pasta: [169737, 158, 5.8, 0.93, 30.86, 1.8],
  breadWhite: [174924, 266, 8.85, 3.33, 49.42, 2.7],
  breadWhole: [172688, 252, 12.45, 3.5, 42.71, 6],
  oatmeal: [173905, 71, 2.54, 1.52, 12, 1.7],
  oats: [169705, 389, 16.89, 6.9, 66.27, 10.6],
  potato: [170438, 87, 1.87, 0.1, 20.13, 1.8],
  sweetPotato: [168483, 90, 2.01, 0.15, 20.71, 3.3],
  corn: [169999, 96, 3.41, 1.5, 20.98, 2.4],
  chickenBreast: [171477, 165, 31.02, 3.57, 0, 0],
  chickenThigh: [172388, 179, 24.76, 8.15, 0, 0],
  beefMince: [174032, 250, 25.93, 15.41, 0, 0],
  beefSteak: [168635, 188, 30.29, 6.55, 0, 0],
  porkTenderloin: [168250, 143, 26.17, 3.51, 0, 0],
  porkBelly: [167812, 518, 9.34, 53.01, 0, 0],
  salmon: [175168, 206, 22.1, 12.35, 0, 0],
  tuna: [171986, 116, 25.51, 0.82, 0, 0],
  cod: [171956, 105, 22.83, 0.86, 0, 0],
  shrimp: [175180, 99, 23.98, 0.28, 0.2, null],
  eggBoiled: [173424, 155, 12.58, 10.61, 1.12, 0],
  eggFried: [173423, 196, 13.61, 14.84, 0.83, 0],
  milkWhole: [171265, 61, 3.15, 3.25, 4.8, 0],
  milkLow: [170872, 42, 3.37, 0.97, 4.99, 0],
  yogurt: [171284, 61, 3.47, 3.25, 4.66, 0],
  greekYogurt: [171304, 97, 9, 5, 3.98, 0],
  cheddar: [173414, 403, 22.87, 33.31, 3.37, 0],
  tofu: [172475, 144, 17.27, 8.72, 2.78, 2.3],
  soymilk: [172446, 54, 3.27, 1.75, 6.28, 0.6],
  blackBeans: [173735, 132, 8.86, 0.54, 23.71, 8.7],
  lentils: [172421, 116, 9.02, 0.38, 20.13, 7.9],
  chickpeas: [173757, 164, 8.86, 2.59, 27.42, 7.6],
  edamame: [168411, 121, 11.91, 5.2, 8.91, 5.2],
  broccoli: [169967, 35, 2.38, 0.41, 7.18, 3.3],
  spinach: [168463, 23, 2.97, 0.26, 3.75, 2.4],
  pakChoi: [170391, 12, 1.56, 0.16, 1.78, 1],
  lettuce: [169249, 15, 1.36, 0.15, 2.87, 1.3],
  tomato: [170457, 18, 0.88, 0.2, 3.89, 1.2],
  cucumber: [168409, 15, 0.65, 0.11, 3.63, 0.5],
  carrot: [170394, 35, 0.76, 0.18, 8.22, 3],
  pepper: [170108, 26, 0.99, 0.3, 6.03, 2.1],
  mushroom: [169252, 28, 2.17, 0.47, 5.29, 2.2],
  onion: [170000, 40, 1.1, 0.1, 9.34, 1.7],
  avocado: [171705, 160, 2, 14.66, 8.53, 6.7],
  apple: [171688, 52, 0.26, 0.17, 13.81, 2.4],
  banana: [173944, 89, 1.09, 0.33, 22.84, 2.6],
  orange: [169097, 47, 0.94, 0.12, 11.75, 2.4],
  strawberries: [167762, 32, 0.67, 0.3, 7.68, 2],
  blueberries: [171711, 57, 0.74, 0.33, 14.49, 2.4],
  grapes: [174683, 69, 0.72, 0.16, 18.1, 0.9],
  watermelon: [167765, 30, 0.61, 0.15, 7.55, 0.4],
  almonds: [170567, 579, 21.15, 49.93, 21.55, 12.5],
  walnuts: [170187, 654, 15.23, 65.21, 13.71, 6.7],
  peanuts: [173806, 587, 24.35, 49.66, 21.26, 8.4],
  peanutButter: [172470, 598, 22.21, 51.36, 22.31, 5],
  oliveOil: [171413, 884, 0, 100, 0, 0],
  cookingOil: [171411, 884, 0, 100, 0, 0],
  butter: [173410, 717, 0.85, 81.11, 0.06, 0],
  sugar: [169655, 387, 0, 0, 99.98, 0],
  honey: [169640, 304, 0.3, 0, 82.4, 0.2],
  darkChocolate: [170273, 598, 7.79, 42.63, 45.9, 10.9],
} as const satisfies Record<string, readonly [number, ...(number | null)[]]>;

export interface CommonFood {
  key: CommonFoodKey;
  /** 存进菜谱里的编号：`usda:<fdcId>`。 */
  id: string;
  /** 每 100 克；没有读数的不出现。 */
  per100: Partial<Record<NutrientKey, number>>;
}

const ORDER: readonly NutrientKey[] = ['intake_calories', 'intake_protein_g', 'intake_fat_g', 'intake_carbs_g', 'fiber_g'];

export const COMMON_FOODS: readonly CommonFood[] = (Object.entries(PER_100G) as [CommonFoodKey, readonly (number | null)[]][])
  .map(([key, [fdcId, ...values]]) => ({
    key,
    id: `usda:${fdcId}`,
    per100: Object.fromEntries(ORDER.flatMap((name, index) => (values[index] == null ? [] : [[name, values[index]]]))),
  }));

const BY_ID = new Map(COMMON_FOODS.map((food) => [food.id, food]));
export const commonFood = (id: string): CommonFood | undefined => BY_ID.get(id);

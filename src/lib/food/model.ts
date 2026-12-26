/**
 * 记一餐的算法：界面上改的是「一道菜」的草稿，存库的是一份的数加份数和实际吃下的比例。
 * 没有读数就是没有，任何一步都不补 0。
 */
import type {
  FoodCategory, FoodConfidence, FoodEntryInput, FoodItem, FoodNutrient, FoodOrigin, FoodProfile, MealType, NutrientKey, NutrientSource,
} from '../../types/food';
import { commonFood } from './commonFoods';

export const NUTRIENTS: readonly NutrientKey[] = ['intake_calories', 'intake_protein_g', 'intake_carbs_g', 'intake_fat_g'];
export const ALL_NUTRIENTS: readonly NutrientKey[] = [...NUTRIENTS, 'fiber_g'];
export const MEALS: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const CATEGORIES: readonly FoodCategory[] = [
  'breakfast', 'rice', 'rice-bowl', 'noodles', 'dumplings', 'bread', 'stir-fry', 'hotpot', 'soup', 'salad', 'protein', 'egg', 'burger', 'pizza',
  'fruit', 'milk', 'drink', 'snack', 'dessert',
];

/** 正在编辑的一道菜。`key` 只给界面认行用。 */
export interface Dish {
  key: number;
  profile: FoodProfile;
  servings: number;
  eatenPercent: number;
  confidence: FoodConfidence | null;
  origin: FoodOrigin;
}

let nextKey = 1;
export const emptyProfile = (): FoodProfile => ({
  name: '', spec: null, category: null, portionAmount: null, portionUnit: null, nutrients: {}, items: [], barcode: null,
});
export const newDish = (origin: FoodOrigin, profile: Partial<FoodProfile> = {}, rest: Partial<Omit<Dish, 'key' | 'profile' | 'origin'>> = {}): Dish => ({
  key: nextKey++,
  // 常用、历史里的那份是响应式对象，拷一份再改，不动列表里的。
  profile: JSON.parse(JSON.stringify({ ...emptyProfile(), ...profile })) as FoodProfile,
  servings: 1,
  eatenPercent: 100,
  confidence: null,
  origin,
  ...rest,
});

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const share = (dish: Dish) => dish.servings * dish.eatenPercent / 100;

/** 实际吃下的某一项；没有读数是 `null`。 */
export const eaten = (dish: Dish, key: NutrientKey): number | null => {
  const nutrient = dish.profile.nutrients[key];
  return nutrient ? round(nutrient.value * share(dish)) : null;
};

/** 用户把「吃下的数」改成了 `value`：倒推一份是多少，来源变成用户自己。`null` 是清掉这个读数。 */
export const setEaten = (dish: Dish, key: NutrientKey, value: number | null): void => {
  if (value === null) { delete dish.profile.nutrients[key]; return; }
  if (value === roundShown(eaten(dish, key), key)) return;
  dish.profile.nutrients[key] = { value: round(value / share(dish), 4), source: 'user' };
};

/** 界面上显示的精度：热量整数，克数一位小数（到 10 克以上取整）。 */
export const roundShown = (value: number | null, key: NutrientKey): number | null => {
  if (value === null) return null;
  return key === 'intake_calories' || value >= 10 ? Math.round(value) : round(value, 1);
};

export type SourceNote = NutrientSource | 'portioned';
/** 数字下面那行字：商家 / 资料给的整份数，只吃了一部分就是「按份量折算」。 */
export const sourceNote = (dish: Dish, key: NutrientKey): SourceNote | null => {
  const source = dish.profile.nutrients[key]?.source;
  if (!source) return null;
  return (source === 'merchant' || source === 'database') && Math.abs(share(dish) - 1) > 1e-9 ? 'portioned' : source;
};

/** 换一份的分量：营养跟着等比变，来源不变。 */
export const setPortion = (dish: Dish, amount: number): void => {
  const { profile } = dish;
  if (!profile.portionAmount || amount <= 0) return;
  const ratio = amount / profile.portionAmount;
  for (const nutrient of Object.values(profile.nutrients)) nutrient.value = round(nutrient.value * ratio, 4);
  profile.portionAmount = amount;
};

/** 几道菜加起来；谁都没有读数就是 `null`。 */
export const totalOf = (dishes: readonly Dish[], key: NutrientKey): number | null => {
  const known = dishes.map((dish) => eaten(dish, key)).filter((value) => value !== null);
  return known.length ? round(known.reduce((sum, value) => sum + value, 0)) : null;
};

/** 食材按克数加出一道菜。某一样没有这项读数时，整项不写：缺一块的合计不是合计。 */
export const recipeNutrients = (items: readonly FoodItem[]): Partial<Record<NutrientKey, FoodNutrient>> => {
  const known = items.map((item) => ({ item, food: commonFood(item.foodId) }));
  if (!known.length || known.some(({ food }) => !food)) return {};
  return Object.fromEntries(ALL_NUTRIENTS.flatMap((key) => {
    const parts = known.map(({ item, food }) => {
      const per100 = food!.per100[key];
      return per100 === undefined ? null : per100 * item.grams / 100;
    });
    if (parts.some((part) => part === null)) return [];
    return [[key, { value: round(parts.reduce<number>((sum, part) => sum + part!, 0)), source: 'database' as const }]];
  }));
};

export const dishReady = (dish: Dish): boolean => dish.profile.name.trim().length > 0;

const pad = (value: number) => String(value).padStart(2, '0');
/** 本地日期 + 时刻 → 带这台电脑时区的 RFC 3339。 */
export const eatenAt = (date: string, time: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const offset = -new Date(year!, month! - 1, day!, hour!, minute!).getTimezoneOffset();
  const size = Math.abs(offset);
  return `${date}T${pad(hour!)}:${pad(minute!)}:00${offset < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
};

export const clockOf = (date: Date): string => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
/** 按钟点猜是哪一餐，用户随时能改。 */
export const mealAt = (time: string): MealType => {
  const hour = Number(time.slice(0, 2));
  if (hour >= 4 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 15) return 'lunch';
  return hour >= 17 && hour < 22 ? 'dinner' : 'snack';
};

export const toEntry = (dish: Dish, meal: MealType, at: string): FoodEntryInput => ({
  ...dish.profile,
  name: dish.profile.name.trim(),
  mealType: meal,
  eatenAt: at,
  servings: dish.servings,
  eatenPercent: dish.eatenPercent,
  confidence: dish.confidence,
  origin: dish.origin,
});

export const fromEntry = (entry: FoodEntryInput): Dish => newDish(entry.origin, {
  name: entry.name, spec: entry.spec, category: entry.category, portionAmount: entry.portionAmount, portionUnit: entry.portionUnit,
  nutrients: entry.nutrients, items: entry.items, barcode: entry.barcode,
}, { servings: entry.servings, eatenPercent: entry.eatenPercent, confidence: entry.confidence });

/** 输入框里的数：收逗号小数，空着是 `null`，读不出是 `undefined`。 */
export const parseAmount = (text: string): number | null | undefined => {
  const clean = text.trim().replace(/[,\uFF0C]/, '.').replace(/\s*(kcal|g|ml|%)$/i, '');
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
};

/** 三大营养素和每克的热量，配比条从左到右就是这个顺序。 */
export const MACROS = [
  { key: 'intake_carbs_g', kcal: 4 }, { key: 'intake_protein_g', kcal: 4 }, { key: 'intake_fat_g', kcal: 9 },
] as const;
export type MacroKey = (typeof MACROS)[number]['key'];
/** 碳水、蛋白质、脂肪各占热量的几成，加起来是 1。 */
export type MacroMix = readonly [number, number, number];
export const MACRO_PRESETS = { staple: [0.6, 0.15, 0.25], balanced: [0.5, 0.2, 0.3], protein: [0.3, 0.4, 0.3] } as const satisfies Record<string, MacroMix>;
/** 还没填热量就先挑了配比：从一顿普通的量开始，用户接着转。 */
const TYPICAL_KCAL = 500;

/** 克数折成的热量配比；缺一项就没有配比。 */
export const macroShares = (dish: Dish): MacroMix | null => {
  const energies = MACROS.map(({ key, kcal }) => (dish.profile.nutrients[key]?.value ?? NaN) * kcal);
  const total = energies.reduce((sum, value) => sum + value, 0);
  return total > 0 ? energies.map((value) => value / total) as unknown as MacroMix : null;
};
const putEaten = (dish: Dish, key: NutrientKey, value: number) => { dish.profile.nutrients[key] = { value: round(value / share(dish), 4), source: 'user' }; };
/** 按配比把热量分成克数。 */
export const setMacroShares = (dish: Dish, mix: MacroMix): void => {
  const energy = eaten(dish, 'intake_calories') || TYPICAL_KCAL;
  putEaten(dish, 'intake_calories', energy);
  MACROS.forEach(({ key, kcal }, index) => putEaten(dish, key, energy * mix[index]! / kcal));
};
/** 改热量：已有配比就保持配比，克数跟着变；没有配比就只记热量。 */
export const setEnergy = (dish: Dish, value: number | null): void => {
  const mix = macroShares(dish);
  setEaten(dish, 'intake_calories', value);
  if (value && mix) setMacroShares(dish, mix);
};
/** 改一项克数：三项都有了，热量跟着重算。照标签一项项抄、热量已经填过的，不去动那个数。 */
export const setMacro = (dish: Dish, key: MacroKey, value: number | null): void => {
  const tied = macroShares(dish) !== null || !dish.profile.nutrients.intake_calories;
  setEaten(dish, key, value);
  if (!tied || !macroShares(dish)) return;
  putEaten(dish, 'intake_calories', MACROS.reduce((sum, macro) => sum + eaten(dish, macro.key)! * macro.kcal, 0));
};

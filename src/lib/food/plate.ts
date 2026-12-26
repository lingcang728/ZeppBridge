/**
 * 记一餐的盘子：点一样食物放一份，合成一道菜。
 *
 * 每样的数是平常一份的量（一碗、一个、一杯），只当起点。加减都在现有的数上加减，用户自己改过的热量和名字不会被冲掉。
 */
import type { FoodCategory, NutrientKey } from '../../types/food';
import type { Dish } from './model';

export type PlateFoodId = Exclude<FoodCategory, 'breakfast' | 'protein' | 'salad'> | 'meat' | 'greens';

interface PlateFood {
  id: PlateFoodId;
  /** 存进记录里的类别，也是图的名字。 */
  category: FoodCategory;
  /** `[热量 kcal, 碳水 g, 蛋白质 g, 脂肪 g]` */
  amounts: readonly [number, number, number, number];
}

export const PLATE_FOODS: readonly PlateFood[] = [
  { id: 'rice', category: 'rice', amounts: [195, 43, 4, 0] },
  { id: 'noodles', category: 'noodles', amounts: [276, 50, 9, 4] },
  { id: 'egg', category: 'egg', amounts: [78, 1, 6, 5] },
  { id: 'meat', category: 'protein', amounts: [180, 0, 25, 8] },
  { id: 'greens', category: 'salad', amounts: [50, 9, 3, 1] },
  { id: 'stir-fry', category: 'stir-fry', amounts: [320, 14, 20, 20] },
  { id: 'fruit', category: 'fruit', amounts: [95, 25, 1, 0] },
  { id: 'milk', category: 'milk', amounts: [153, 12, 8, 8] },
  { id: 'drink', category: 'drink', amounts: [140, 35, 0, 0] },
  { id: 'bread', category: 'bread', amounts: [160, 30, 5, 2] },
  { id: 'dumplings', category: 'dumplings', amounts: [520, 62, 22, 20] },
  { id: 'rice-bowl', category: 'rice-bowl', amounts: [650, 85, 28, 20] },
  { id: 'hotpot', category: 'hotpot', amounts: [750, 40, 45, 45] },
  { id: 'burger', category: 'burger', amounts: [540, 45, 27, 28] },
  { id: 'pizza', category: 'pizza', amounts: [290, 34, 12, 11] },
  { id: 'soup', category: 'soup', amounts: [120, 12, 6, 5] },
  { id: 'dessert', category: 'dessert', amounts: [380, 50, 5, 18] },
  { id: 'snack', category: 'snack', amounts: [200, 15, 5, 14] },
];
const BY_ID = new Map(PLATE_FOODS.map((food) => [food.id, food]));
export const plateFood = (id: PlateFoodId): PlateFood => BY_ID.get(id)!;

/** 盘子里的一样，和它有几份。 */
export interface Piece { id: PlateFoodId; count: number }
/** 盘子最多放几样；一样最多几份。 */
export const PLATE_FULL = 8;
export const PIECE_MAX = 20;

const KEYS: readonly NutrientKey[] = ['intake_calories', 'intake_carbs_g', 'intake_protein_g', 'intake_fat_g'];

/** 盘子上的一个位置：横、竖占百分之几。 */
export type Spot = readonly [x: number, y: number];
/** 盘子的宽高比：横着走百分之一比竖着走远。 */
const PLATE_WIDE = 1.85;
/**
 * 样数变了，各样换到哪个位置：总路程最短的那种坐法，谁也不从谁身上穿过去。
 * `now` 是每一样此刻的位置，刚放进来的是 `null`，坐剩下的那个。返回每一样坐第几个位置。
 */
export const seatNear = (now: readonly (Spot | null)[], spots: readonly Spot[]): number[] => {
  const far = (at: Spot | null, spot: number) => (at ? ((at[0] - spots[spot]![0]) * PLATE_WIDE) ** 2 + (at[1] - spots[spot]![1]) ** 2 : 0);
  const seats = now.map((_, index) => index);
  for (let better = true; better;) {
    better = false;
    for (let a = 0; a < seats.length; a += 1) for (let b = a + 1; b < seats.length; b += 1) {
      const kept = far(now[a]!, seats[a]!) + far(now[b]!, seats[b]!), swapped = far(now[a]!, seats[b]!) + far(now[b]!, seats[a]!);
      if (swapped < kept - 0.01) { [seats[a], seats[b]] = [seats[b]!, seats[a]!]; better = true; }
    }
  }
  return seats;
};

/** 热量最多的那样：代表整盘的图。 */
export const leadPiece = (pieces: readonly Piece[]): Piece | null =>
  pieces.reduce<Piece | null>((lead, piece) => (!lead || plateFood(piece.id).amounts[0] * piece.count > plateFood(lead.id).amounts[0] * lead.count ? piece : lead), null);

export const canPut = (pieces: readonly Piece[], id: PlateFoodId): boolean => {
  const there = pieces.find((piece) => piece.id === id);
  return there ? there.count < PIECE_MAX : pieces.length < PLATE_FULL;
};

/** 放进或拿走一份，返回新的盘子；`dish` 的数跟着变。清掉过的那项读数保持空着。 */
export const changePlate = (dish: Dish, pieces: readonly Piece[], id: PlateFoodId, by: 1 | -1): Piece[] => {
  const share = dish.servings * dish.eatenPercent / 100;
  plateFood(id).amounts.forEach((amount, index) => {
    const key = KEYS[index]!;
    const now = dish.profile.nutrients[key]?.value;
    if (now === undefined && (by < 0 || pieces.length)) return;
    dish.profile.nutrients[key] = { value: Math.max(0, Math.round(((now ?? 0) + by * amount / share) * 100) / 100), source: 'user' };
  });
  if (by > 0 && !pieces.some((piece) => piece.id === id)) return [...pieces, { id, count: 1 }];
  return pieces.map((piece) => (piece.id === id ? { ...piece, count: piece.count + by } : piece)).filter((piece) => piece.count > 0);
};

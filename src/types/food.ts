/** 记一餐（后端 core::storage::food_local / food / food_products）。 */
export type NutrientKey = 'intake_calories' | 'intake_protein_g' | 'intake_fat_g' | 'intake_carbs_g' | 'fiber_g';
export type NutrientSource = 'merchant' | 'ai_estimate' | 'ai_reviewed' | 'database' | 'user';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodOrigin = 'manual' | 'favorite' | 'barcode' | 'ai_paste' | 'mcp';
export type FoodConfidence = 'low' | 'medium' | 'high';
export type FoodCategory =
  | 'breakfast' | 'burger' | 'dessert' | 'dumplings' | 'fruit' | 'noodles'
  | 'pizza' | 'protein' | 'rice-bowl' | 'salad' | 'snack' | 'soup'
  | 'rice' | 'egg' | 'bread' | 'milk' | 'drink' | 'stir-fry' | 'hotpot';

export interface FoodNutrient { value: number; source: NutrientSource }
export interface FoodItem { foodId: string; grams: number }

/** 一样食物：营养素都按**一份**记，没有读数的不出现。 */
export interface FoodProfile {
  name: string;
  spec: string | null;
  category: FoodCategory | null;
  portionAmount: number | null;
  portionUnit: 'g' | 'ml' | null;
  nutrients: Partial<Record<NutrientKey, FoodNutrient>>;
  items: FoodItem[];
  barcode: string | null;
}

export interface FoodEntryInput extends FoodProfile {
  mealType: MealType;
  /** RFC 3339，带本地时区。 */
  eatenAt: string;
  servings: number;
  eatenPercent: number;
  confidence: FoodConfidence | null;
  origin: FoodOrigin;
}

export interface FoodLocalEntry extends FoodEntryInput {
  id: number;
  batchId: number;
  date: string;
  photoId?: string;
}

export interface FoodDayItem {
  entry: {
    date: string;
    foodName?: string | null;
    foodText?: string | null;
    mealType?: string | null;
    mealtime?: string | null;
    nutrients: Partial<Record<NutrientKey, number>>;
    entryKey?: string | null;
  };
  hidden: boolean;
  /** 自己记的才有；Zepp 同步来的为空。 */
  local?: FoodLocalEntry;
}

export interface FoodDay {
  date: string;
  items: FoodDayItem[];
  totals: Partial<Record<NutrientKey, number>>;
}

export interface FoodFavorite extends FoodProfile { id: number }
export interface FoodQuickList { favorites: FoodFavorite[]; recent: FoodProfile[] }
export interface FoodSaved { batchId: number; ids: number[] }

export interface FoodProduct {
  barcode: string;
  name: string | null;
  brand: string | null;
  quantity: string | null;
  unit: 'g' | 'ml';
  packageAmount: number | null;
  servingAmount: number | null;
  per100: Partial<Record<NutrientKey, number>>;
}

/** 压好的两份图，base64、不带 `data:` 前缀。 */
export interface FoodPhotoInput { thumb: string; review: string }
export interface FoodPhotoData { mime: string; data: string }

/**
 * 用户从自己的 AI 那里粘回来的结果。
 *
 * AI 会在 JSON 外面包代码块、前后加话、把数字写成 "650 kcal"，这些都收；读不出的数当没有，不当 0。
 * 粘进来的内容是数据：只取认识的字段，别的一概不看。
 */
import type { FoodCategory, FoodConfidence, FoodNutrient, NutrientKey, NutrientSource } from '../../types/food';
import { ALL_NUTRIENTS, CATEGORIES, newDish, type Dish } from './model';

const ALIASES: Record<NutrientKey, readonly string[]> = {
  intake_calories: ['calories_kcal', 'intake_calories', 'calories', 'kcal', 'energy_kcal', 'energy'],
  intake_protein_g: ['protein_g', 'intake_protein_g', 'protein'],
  intake_carbs_g: ['carbs_g', 'intake_carbs_g', 'carbs', 'carbohydrates_g', 'carbohydrates'],
  intake_fat_g: ['fat_g', 'intake_fat_g', 'fat'],
  fiber_g: ['fiber_g', 'fibre_g', 'fiber', 'fibre'],
};
/** 和后端一样的上限：超出的多半是单位写错，当没有读数。 */
const LIMIT: Record<NutrientKey, number> = {
  intake_calories: 10_000, intake_protein_g: 2000, intake_carbs_g: 2000, intake_fat_g: 2000, fiber_g: 1000,
};
const MAX_DISHES = 30;
const KJ_PER_KCAL = 4.184;

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max).trim();
  return clean || null;
};

/** 数字，或者带单位、带「约」的文字。 */
const amount = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const found = /(?:^|[^\d.-])(\d+(?:[.,]\d+)?)\s*(kj)?/i.exec(` ${value.replace(/(\d),(?=\d{3}(?!\d))/g, '$1')}`);
  if (!found) return null;
  const number = Number(found[1]!.replace(',', '.'));
  return found[2] ? Math.round(number / KJ_PER_KCAL) : number;
};

const SOURCES: Record<string, NutrientSource> = {
  merchant: 'merchant', label: 'merchant', printed: 'merchant', menu: 'merchant', database: 'database', user: 'user',
};
const nutrient = (raw: unknown, key: NutrientKey, fallback: NutrientSource): FoodNutrient | null => {
  const value = amount(isObject(raw) ? raw.value : raw);
  if (value === null || value > LIMIT[key]) return null;
  const source = isObject(raw) && typeof raw.source === 'string' ? SOURCES[raw.source.toLowerCase()] ?? 'ai_estimate' : fallback;
  return { value: Math.round(value * 100) / 100, source };
};

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  (typeof value === 'string' && (allowed as readonly string[]).includes(value.toLowerCase()) ? value.toLowerCase() as T : null);
const between = (value: number | null, low: number, high: number): number | null => (value !== null && value >= low && value <= high ? value : null);

const dishFrom = (raw: unknown): Dish | null => {
  if (!isObject(raw)) return null;
  const name = text(raw.name ?? raw.dish, 120);
  // 只有「…」的是提示词里的格式样例被原样粘了回来，不是一道菜。
  if (!name || !/[\p{L}\p{N}]/u.test(name)) return null;
  const given = isObject(raw.nutrients) ? raw.nutrients : raw;
  const nutrients: Partial<Record<NutrientKey, FoodNutrient>> = {};
  for (const key of ALL_NUTRIENTS) {
    const alias = ALIASES[key].find((candidate) => given[candidate] !== undefined && given[candidate] !== null);
    const read = alias ? nutrient(given[alias], key, 'ai_estimate') : null;
    if (read) nutrients[key] = read;
  }
  const portion = isObject(raw.portion) ? raw.portion : {};
  const portionAmount = between(amount(portion.amount), 0.1, 20_000);
  const portionUnit = portionAmount === null ? null : oneOf(portion.unit, ['g', 'ml'] as const);
  return newDish('ai_paste', {
    name,
    spec: text(raw.spec, 200),
    category: oneOf<FoodCategory>(raw.category, CATEGORIES),
    portionAmount: portionUnit ? portionAmount : null,
    portionUnit,
    nutrients,
  }, {
    servings: between(amount(raw.servings), 0.1, 50) ?? 1,
    confidence: oneOf<FoodConfidence>(raw.confidence, ['low', 'medium', 'high']),
  });
};

/** 从一段话里找出第一块完整的 JSON（括号在字符串里的不算）。 */
const jsonIn = (reply: string): unknown => {
  for (let start = reply.search(/[[{]/); start >= 0 && start < reply.length;) {
    let depth = 0, quoted = false, end = -1;
    for (let at = start; at < reply.length; at++) {
      const char = reply[at];
      if (quoted) { if (char === '\\') at++; else if (char === '"') quoted = false; continue; }
      if (char === '"') quoted = true;
      else if (char === '{' || char === '[') depth++;
      else if ((char === '}' || char === ']') && --depth === 0) { end = at; break; }
    }
    if (end < 0) return undefined;
    try { return JSON.parse(reply.slice(start, end + 1)) as unknown; } catch { /* 这一块不是 JSON，往后找 */ }
    const next = reply.slice(start + 1).search(/[[{]/);
    if (next < 0) return undefined;
    start += next + 1;
  }
  return undefined;
};

/** 读不出任何一道菜时是空数组。 */
export const parseAiResult = (reply: string): Dish[] => {
  const parsed = jsonIn(reply.slice(0, 200_000));
  const list = Array.isArray(parsed) ? parsed
    : isObject(parsed) ? (Array.isArray(parsed.dishes) ? parsed.dishes : [parsed]) : [];
  return list.slice(0, MAX_DISHES).map(dishFrom).filter((dish) => dish !== null);
};

/**
 * AI 核对过一条已经存好的记录：数变了的标成「AI 核对后修改」，没变的保留原来的来源；AI 没给的数不动。
 * 份数和实际吃下的比例是用户说的，AI 改不了。
 */
export const mergeReview = (current: Dish, reviewed: Dish): Dish => {
  const nutrients = { ...current.profile.nutrients };
  for (const key of ALL_NUTRIENTS) {
    const next = reviewed.profile.nutrients[key];
    if (next && Math.abs((nutrients[key]?.value ?? NaN) - next.value) >= 0.05 || (next && !nutrients[key])) {
      nutrients[key] = { value: next.value, source: 'ai_reviewed' };
    }
  }
  return {
    ...current,
    confidence: reviewed.confidence ?? current.confidence,
    profile: {
      ...current.profile,
      name: reviewed.profile.name,
      spec: reviewed.profile.spec ?? current.profile.spec,
      category: reviewed.profile.category ?? current.profile.category,
      nutrients,
    },
  };
};

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../i18n';
import { mealPrompt } from '../aiPrompt';
import { mergeReview, parseAiResult } from '../aiResult';
import { COMMON_FOODS, commonFood } from '../commonFoods';
import { eaten, eatenAt, macroShares, MACRO_PRESETS, mealAt, newDish, parseAmount, recipeNutrients, roundShown, setEaten, setEnergy, setMacro, setMacroShares, setPortion, sourceNote, toEntry, totalOf } from '../model';

const bowl = () => newDish('ai_paste', {
  name: '照烧鸡肉饭',
  nutrients: {
    intake_calories: { value: 650, source: 'merchant' },
    intake_protein_g: { value: 42.5, source: 'ai_estimate' },
  },
}, { eatenPercent: 80 });

describe('the macro split', () => {
  const grams = (dish: ReturnType<typeof newDish>) => (['intake_carbs_g', 'intake_protein_g', 'intake_fat_g', 'intake_calories'] as const).map((key) => eaten(dish, key));

  it('keeps grams and energy consistent whichever one is changed', () => {
    const dish = newDish('manual');
    setMacroShares(dish, MACRO_PRESETS.staple);
    expect(grams(dish)[3]).toBe(500);
    const [carbs, protein, fat] = grams(dish) as number[];
    expect(Math.abs(carbs * 4 + protein * 4 + fat * 9 - 500)).toBeLessThan(10);
    const before = macroShares(dish)!;
    setEnergy(dish, 1000);
    expect(grams(dish)[1]).toBeCloseTo(protein * 2, 0);
    expect(macroShares(dish)!.map((share) => Math.round(share * 10))).toEqual(before.map((share) => Math.round(share * 10)));
  });

  it('leaves a typed energy alone while the label is being copied down', () => {
    const dish = newDish('manual');
    setEnergy(dish, 420);
    setMacro(dish, 'intake_protein_g', 20);
    setMacro(dish, 'intake_carbs_g', 50);
    setMacro(dish, 'intake_fat_g', 12);
    expect(grams(dish)[3]).toBe(420);
  });
});

describe('a dish', () => {
  it('scales a serving by what was eaten and never fills a gap with zero', () => {
    const dish = bowl();
    expect(eaten(dish, 'intake_calories')).toBe(520);
    expect(eaten(dish, 'intake_protein_g')).toBe(34);
    expect(eaten(dish, 'intake_fat_g')).toBeNull();
    expect(totalOf([dish, newDish('manual')], 'intake_calories')).toBe(520);
    expect(totalOf([dish], 'intake_fat_g')).toBeNull();
    expect(toEntry(dish, 'lunch', 'x').nutrients).not.toHaveProperty('intake_fat_g');
  });

  it('says where each number comes from', () => {
    const dish = bowl();
    expect(sourceNote(dish, 'intake_calories')).toBe('portioned');
    expect(sourceNote(dish, 'intake_protein_g')).toBe('ai_estimate');
    expect(sourceNote(dish, 'intake_fat_g')).toBeNull();
    dish.eatenPercent = 100;
    expect(sourceNote(dish, 'intake_calories')).toBe('merchant');
  });

  it('keeps the edited number when it is read back, and leaves untouched ones alone', () => {
    const dish = bowl();
    setEaten(dish, 'intake_calories', 520);
    expect(dish.profile.nutrients.intake_calories).toEqual({ value: 650, source: 'merchant' });
    setEaten(dish, 'intake_fat_g', 16);
    expect(dish.profile.nutrients.intake_fat_g).toEqual({ value: 20, source: 'user' });
    expect(roundShown(eaten(dish, 'intake_fat_g'), 'intake_fat_g')).toBe(16);
    setEaten(dish, 'intake_fat_g', null);
    expect(eaten(dish, 'intake_fat_g')).toBeNull();
  });

  it('rescales a product when the serving size changes', () => {
    const dish = newDish('barcode', { name: 'x', portionAmount: 25, portionUnit: 'g', nutrients: { intake_calories: { value: 126, source: 'database' } } });
    setPortion(dish, 100);
    expect(dish.profile).toMatchObject({ portionAmount: 100, nutrients: { intake_calories: { value: 504, source: 'database' } } });
    setPortion(dish, 0);
    expect(dish.profile.portionAmount).toBe(100);
  });

  it('adds up ingredients, and drops a nutrient one of them has no reading for', () => {
    const egg = commonFood('usda:173424')!, rice = commonFood('usda:168930')!;
    const made = recipeNutrients([{ foodId: egg.id, grams: 100 }, { foodId: rice.id, grams: 200 }]);
    expect(made.intake_calories).toEqual({ value: 415, source: 'database' });
    expect(made.fiber_g).toBeUndefined();
    expect(recipeNutrients([{ foodId: 'usda:0', grams: 100 }])).toEqual({});
    expect(new Set(COMMON_FOODS.map((food) => food.id)).size).toBe(COMMON_FOODS.length);
  });

  it('reads typed amounts and writes local times with their offset', () => {
    expect([parseAmount('12,5'), parseAmount(' 650 kcal'), parseAmount(''), parseAmount('abc'), parseAmount('-3')])
      .toEqual([12.5, 650, null, undefined, undefined]);
    expect(eatenAt('2026-11-27', '12:30')).toMatch(/^2026-11-27T12:30:00[+-]\d\d:\d\d$/);
    expect(new Date(eatenAt('2026-11-27', '12:30')).getHours()).toBe(12);
    expect(['07:10', '12:30', '16:00', '19:20', '23:50'].map(mealAt)).toEqual(['breakfast', 'lunch', 'snack', 'dinner', 'snack']);
  });
});

describe('a pasted AI reply', () => {
  const reply = `好的，这是结果：
\`\`\`json
{ "dishes": [
  { "name": "照烧鸡肉饭", "spec": "大份 {加蛋}", "servings": 1, "category": "rice-bowl", "confidence": "HIGH",
    "portion": { "amount": "约 420", "unit": "g" },
    "nutrients": { "calories_kcal": { "value": 650, "source": "merchant" }, "protein_g": { "value": "42.5 g", "source": "estimate" },
      "carbs_g": 75, "fat_g": { "value": null, "source": "estimate" }, "fiber_g": "不清楚" } },
  { "name": "味噌汤", "category": "moon-rock", "nutrients": { "calories_kcal": "1,200 kJ", "protein_g": -4 } },
  { "spec": "没有名字的不要" }
] }
\`\`\`
希望有帮助 {}`;

  it('is read through fences and prose, unknown stays unknown', () => {
    const [first, second, ...rest] = parseAiResult(reply);
    expect(rest).toEqual([]);
    expect(first!.profile).toMatchObject({ name: '照烧鸡肉饭', spec: '大份 {加蛋}', category: 'rice-bowl', portionAmount: 420, portionUnit: 'g' });
    expect(first!.confidence).toBe('high');
    expect(first!.profile.nutrients).toEqual({
      intake_calories: { value: 650, source: 'merchant' },
      intake_protein_g: { value: 42.5, source: 'ai_estimate' },
      intake_carbs_g: { value: 75, source: 'ai_estimate' },
    });
    expect(second!.profile.category).toBeNull();
    expect(second!.profile.nutrients).toEqual({ intake_calories: { value: 287, source: 'ai_estimate' } });
    expect(first!.eatenPercent).toBe(100);
  });

  it('accepts a bare list or a single dish and refuses everything else', () => {
    expect(parseAiResult('[{"name":"A","calories":100}]')[0]!.profile.nutrients.intake_calories?.value).toBe(100);
    expect(parseAiResult('{"name":"A","kcal":"约 99999999"}')[0]!.profile.nutrients).toEqual({});
    for (const junk of ['', 'I can’t see the image.', '{"dishes": []}', '{"a": [', '[1, 2]', 'null']) expect(parseAiResult(junk)).toEqual([]);
  });

  it('marks only the numbers a review changed, and never the portion eaten', () => {
    const current = bowl();
    const reviewed = parseAiResult('{"name":"照烧鸡腿饭","servings":3,"nutrients":{"calories_kcal":700,"protein_g":42.5,"fat_g":null,"carbs_g":80}}')[0]!;
    const merged = mergeReview(current, reviewed);
    expect(merged.profile.name).toBe('照烧鸡腿饭');
    expect(merged.profile.nutrients).toEqual({
      intake_calories: { value: 700, source: 'ai_reviewed' },
      intake_protein_g: { value: 42.5, source: 'ai_estimate' },
      intake_carbs_g: { value: 80, source: 'ai_reviewed' },
    });
    expect([merged.servings, merged.eatenPercent, merged.key]).toEqual([1, 80, current.key]);
  });
});

describe('the prompt', () => {
  afterEach(() => setLocale('zh'));

  it('asks for a shape the reader understands, and pasting it straight back is not a dish', () => {
    for (const locale of ['zh', 'en'] as const) {
      setLocale(locale);
      const prompt = mealPrompt();
      const shape = /```json\n([\s\S]+?)\n```/.exec(prompt)![1]!;
      expect(parseAiResult(prompt), locale).toEqual([]);
      const [dish] = parseAiResult(shape.replace('"name": "…"', '"name": "x"'));
      expect(dish!.profile.nutrients, locale).toEqual({});
      expect(prompt.includes('undefined')).toBe(false);
    }
  });

  it('carries the food being checked and nothing about when it was eaten', () => {
    const prompt = mealPrompt(bowl());
    expect(prompt).toContain('照烧鸡肉饭');
    expect(prompt).toContain('"fat_g": null');
    expect(prompt).not.toMatch(/2026|lunch|80/);
  });
});

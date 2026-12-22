/**
 * 演示：记一餐。菜、数字、条码商品都是编的；录入、撤销、隐藏只改内存，日合计写回演示的饮食曲线。
 *
 * 条码查询不联网，任何校验位正确的条码都回同一样虚构的商品（末位是 0 的当作没有收录）。
 */
import { messagesOf, defineMessages } from '../i18n';
import { validBarcode } from '../lib/food/barcode';
import type { FoodDay, FoodDayItem, FoodEntryInput, FoodFavorite, FoodLocalEntry, FoodNutrient, FoodProfile, NutrientKey, NutrientSource } from '../types/food';
import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';

const messages = defineMessages(
  {
    toast: '牛油果鸡蛋吐司', oatmeal: '燕麦粥配水煮蛋', bowl: '照烧鸡肉饭', bowlSpec: '标准份 · 加溏心蛋', noodles: '番茄牛腩面',
    salad: '鸡胸沙拉', dumplings: '玉米猪肉水饺', soup: '味噌汤', yogurt: '希腊酸奶配莓果', bar: '海盐黑巧燕麦棒', brand: '示例食品',
  },
  {
    toast: 'Avocado egg toast', oatmeal: 'Oatmeal with boiled eggs', bowl: 'Teriyaki chicken rice', bowlSpec: 'Regular · soft-boiled egg', noodles: 'Tomato beef noodles',
    salad: 'Chicken breast salad', dumplings: 'Pork & corn dumplings', soup: 'Miso soup', yogurt: 'Greek yogurt with berries', bar: 'Sea salt oat bar', brand: 'Example Foods',
  },
  {
    toast: 'Tostada de aguacate y huevo', oatmeal: 'Avena con huevos cocidos', bowl: 'Arroz con pollo teriyaki', bowlSpec: 'Normal · huevo poco hecho', noodles: 'Fideos con ternera y tomate',
    salad: 'Ensalada de pechuga de pollo', dumplings: 'Empanadillas de cerdo y maíz', soup: 'Sopa de miso', yogurt: 'Yogur griego con frutos rojos', bar: 'Barrita de avena con sal marina', brand: 'Alimentos de ejemplo',
  },
  'demo/food',
);

const KEYS: readonly NutrientKey[] = ['intake_calories', 'intake_protein_g', 'intake_carbs_g', 'intake_fat_g'];
const rejected = (code: string) => Object.assign(new Error(code), { code });
const numbers = (values: readonly (number | null)[], source: NutrientSource): Partial<Record<NutrientKey, FoodNutrient>> =>
  Object.fromEntries(KEYS.flatMap((key, index) => (values[index] == null ? [] : [[key, { value: values[index], source }]])));

/** 访客把提示词复制走以后，「粘贴 AI 的回复」读到的就是这一段；复制别的照原样给。 */
export const demoClipboardReply = (clipboard: string): string => {
  if (!clipboard.includes('"calories_kcal"') || !clipboard.includes('```json')) return clipboard;
  const t = messagesOf(messages);
  return `\`\`\`json\n${JSON.stringify({ dishes: [{
    name: t.bowl, spec: t.bowlSpec, servings: 1, category: 'rice-bowl', confidence: 'medium', portion: { amount: null, unit: 'g' },
    nutrients: {
      calories_kcal: { value: 650, source: 'merchant' }, protein_g: { value: 42.5, source: 'estimate' },
      carbs_g: { value: 75, source: 'estimate' }, fat_g: { value: 20, source: 'estimate' }, fiber_g: { value: null, source: 'estimate' },
    },
  }] }, null, 2)}\n\`\`\``;
};

export const createDemoFood = (data: DemoData, copyText: (text: string) => void): Record<string, DemoHandler> => {
  const today = `${data.now.getFullYear()}-${String(data.now.getMonth() + 1).padStart(2, '0')}-${String(data.now.getDate()).padStart(2, '0')}`;
  const profile = (name: string, category: FoodProfile['category'], values: readonly (number | null)[], source: NutrientSource, spec: string | null = null): FoodProfile =>
    ({ name, spec, category, portionAmount: null, portionUnit: null, nutrients: numbers(values, source), items: [], barcode: null });

  const local: FoodLocalEntry[] = [];
  const hidden = new Set<string>();
  const photos = new Map<string, { thumb: string; review: string }>();
  const removed = new Set<number>();
  const added: FoodFavorite[] = [];
  let nextId = 100;
  let nextBatch = 10;

  const favorites = (): FoodFavorite[] => {
    const t = messagesOf(messages);
    const made: FoodFavorite[] = [
      { id: 1, ...profile(t.toast, 'breakfast', [340, 14, 30, 18], 'user') },
      { id: 2, ...profile(t.salad, 'salad', [380, 38, 18, 17], 'user') },
      { id: 3, ...profile(t.dumplings, 'dumplings', [520, 22, 62, 20], 'ai_estimate') },
    ];
    return [...added, ...made].filter((item) => !removed.has(item.id));
  };
  const recent = (): FoodProfile[] => {
    const t = messagesOf(messages);
    const logged = [...local].reverse().map(({ name, spec, category, portionAmount, portionUnit, nutrients, items, barcode }) =>
      ({ name, spec, category, portionAmount, portionUnit, nutrients, items, barcode }));
    const known = new Set(favorites().map((item) => item.name));
    return [...logged, profile(t.noodles, 'noodles', [640, 31, 82, 19], 'ai_estimate'), profile(t.bowl, 'rice-bowl', [650, 42.5, 75, 20], 'merchant', t.bowlSpec), profile(t.yogurt, 'fruit', [230, 17, 24, 8], 'user'), profile(t.soup, 'soup', [60, 4, 6, null], 'user')]
      .filter((item) => !known.has(item.name) && known.add(item.name)).slice(0, 6);
  };

  /** 当天还没有人动过时，曲线上那一点就是 Zepp 那边的合计；今天只记了早餐。 */
  const cloudTotals = new Map<string, Partial<Record<NutrientKey, number>>>();
  const cloudOf = (date: string) => {
    let known = cloudTotals.get(date);
    if (!known) {
      known = date === today ? { intake_calories: 430, intake_protein_g: 18, intake_carbs_g: 44, intake_fat_g: 20 }
        : Object.fromEntries(KEYS.flatMap((key) => { const point = data.metrics[key]?.find((item) => item.date === date); return point ? [[key, point.value]] : []; }));
      cloudTotals.set(date, known);
    }
    return known;
  };
  const cloud = (date: string): FoodDayItem[] => {
    const t = messagesOf(messages);
    const total = cloudOf(date);
    if (total.intake_calories === undefined) return [];
    const meals = date === today ? [[t.oatmeal, 'breakfast', '07:40', 1] as const]
      : [[t.oatmeal, 'breakfast', '07:40', 0.25] as const, [t.noodles, 'lunch', '12:20', 0.4] as const, [t.salad, 'dinner', '18:50', 0.35] as const];
    return meals.map(([name, meal, clock, part], index) => {
      const entryKey = `zepp:demo-${date}-${index}`;
      return {
        entry: {
          date, foodName: name, foodText: null, mealType: meal, mealtime: `${date}T${clock}:00`, entryKey,
          nutrients: Object.fromEntries(Object.entries(total).map(([key, value]) => [key, Math.round(value * part)])),
        },
        hidden: hidden.has(entryKey),
      };
    });
  };
  const eatenOf = (entry: FoodLocalEntry) => Object.fromEntries(Object.entries(entry.nutrients)
    .map(([key, nutrient]) => [key, Math.round(nutrient.value * entry.servings * entry.eatenPercent) / 100]));
  const day = (date: string): FoodDay => {
    const items = [
      ...cloud(date),
      ...local.filter((entry) => entry.date === date).map((entry): FoodDayItem => ({
        entry: { date, foodName: entry.name, foodText: entry.spec, mealType: entry.mealType, mealtime: entry.eatenAt, entryKey: `local:${entry.id}`, nutrients: eatenOf(entry) },
        hidden: false,
        local: entry,
      })),
    ];
    const totals: Partial<Record<NutrientKey, number>> = {};
    for (const item of items) {
      if (item.hidden) continue;
      for (const [key, value] of Object.entries(item.entry.nutrients) as [NutrientKey, number][]) totals[key] = Math.round(((totals[key] ?? 0) + value) * 100) / 100;
    }
    return { date, items, totals };
  };
  /** 和后端一样：记了、改了、隐藏了，当天的合计曲线跟着变。 */
  const settle = (date: string) => {
    const { totals } = day(date);
    for (const key of KEYS) {
      const points = data.metrics[key] ??= [];
      const at = points.findIndex((point) => point.date === date);
      const value = totals[key];
      if (value === undefined) { if (at >= 0) points.splice(at, 1); } else if (at >= 0) points[at] = { ...points[at]!, value };
      else { points.push({ date, value }); points.sort((a, b) => a.date.localeCompare(b.date)); }
    }
  };
  settle(today);

  const checked = (entry: FoodEntryInput) => {
    if (!entry.name.trim()) throw rejected('err.food.name');
    if (new Date(entry.eatenAt).getTime() > Date.now() + 5 * 60_000) throw rejected('err.food.future');
    if (entry.servings < 0.1 || entry.servings > 50 || entry.eatenPercent < 1 || entry.eatenPercent > 100) throw rejected('err.food.amount');
    return structuredClone(entry);
  };

  return {
    food_day: (args) => structuredClone(day(String(args.date))),
    food_save: (args) => {
      const entries = (args.entries as FoodEntryInput[]).map(checked);
      if (!entries.length) throw rejected('err.food.empty');
      const batchId = nextBatch++;
      const photo = args.photo as { thumb: string; review: string } | null;
      if (photo) photos.set(`demo-${batchId}`, photo);
      const made = entries.map((entry): FoodLocalEntry => ({ ...entry, id: nextId++, batchId, date: entry.eatenAt.slice(0, 10), ...(photo ? { photoId: `demo-${batchId}` } : {}) }));
      local.push(...made);
      made.forEach((entry) => settle(entry.date));
      return { batchId, ids: made.map((entry) => entry.id) };
    },
    food_update: (args) => {
      const at = local.findIndex((entry) => entry.id === Number(args.id));
      if (at < 0) return false;
      const before = local[at]!;
      const next = checked(args.entry as FoodEntryInput);
      local[at] = { ...before, ...next, date: next.eatenAt.slice(0, 10) };
      settle(before.date);
      settle(local[at]!.date);
      return true;
    },
    food_delete: (args) => {
      const at = local.findIndex((entry) => entry.id === Number(args.id));
      if (at < 0) return false;
      const [gone] = local.splice(at, 1);
      settle(gone!.date);
      return true;
    },
    food_undo_batch: (args) => {
      const gone = local.filter((entry) => entry.batchId === Number(args.batchId));
      for (const entry of gone) local.splice(local.indexOf(entry), 1);
      gone.forEach((entry) => settle(entry.date));
      return gone.length > 0;
    },
    food_set_hidden: (args) => {
      const key = String(args.key);
      if (args.hidden) hidden.add(key); else hidden.delete(key);
      settle(String(args.date));
      return true;
    },
    food_quick_list: () => structuredClone({ favorites: favorites(), recent: recent() }),
    food_favorite_save: (args) => {
      const id = nextId++;
      added.unshift({ id, ...structuredClone(args.profile as FoodProfile) });
      return id;
    },
    food_favorite_delete: (args) => { removed.add(Number(args.id)); return true; },
    food_photo: (args) => {
      const found = photos.get(String(args.id));
      return found ? { mime: 'image/webp', data: args.review ? found.review : found.thumb } : null;
    },
    food_barcode_lookup: (args) => {
      const barcode = String(args.barcode);
      if (!validBarcode(barcode)) throw rejected('err.food.barcode');
      if (barcode.endsWith('0')) throw rejected('err.food.product_missing');
      const t = messagesOf(messages);
      return { barcode, name: t.bar, brand: t.brand, quantity: '160 g', unit: 'g', packageAmount: 160, servingAmount: 40, per100: { intake_calories: 440, intake_protein_g: 9, intake_carbs_g: 55, intake_fat_g: 19, fiber_g: 8 } };
    },
    // 演示不碰访客的剪贴板：只记住提示词，好让下一步「粘贴」有东西可读。
    food_handoff_copy: (args) => { copyText(String(args.prompt)); return null; },
  };
};

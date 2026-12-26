/**
 * 咖啡因：各种饮品含多少、喝下去以后身体里还剩多少。
 *
 * 含量是每 100 mL 的典型值，真实的一杯会差不少，所以界面写「约」、毫克数能改：
 * - 美式 44.5、浓缩 134、红茶 22、可乐 11、能量饮料 32：EFSA 2015《咖啡因安全性科学意见》的欧洲各国含量资料
 *   （滤泡咖啡 445、浓缩 1340、红茶 220、可乐 108、能量饮料 320 mg/L）；
 * - 奶茶 32：香港食物安全中心与消费者委员会 2013 年检测，台式奶茶平均 320 mg/L；
 * - 拿铁 33：一份浓缩（EFSA：60 mL 约 80 mg）配到 240 mL。
 *
 * 剩余量用一室模型：吸收很快（约 45 分钟到峰值），之后按半衰期减半。半衰期默认 5 小时（Drake 等，2013，
 * J Clin Sleep Med），个人差别大，可以调。
 */
export const DRINKS = [
  { kind: 'americano', art: 'drink-americano', per100: 44.5, ml: 250 },
  { kind: 'latte', art: 'drink-latte', per100: 33, ml: 300 },
  { kind: 'espresso', art: 'drink-espresso', per100: 134, ml: 60 },
  { kind: 'tea', art: 'drink-tea', per100: 22, ml: 250 },
  { kind: 'milk_tea', art: 'drink-milk-tea', per100: 32, ml: 500 },
  { kind: 'energy', art: 'drink-energy', per100: 32, ml: 250 },
  { kind: 'cola', art: 'drink-cola', per100: 10.8, ml: 330 },
] as const;
export type DrinkKind = (typeof DRINKS)[number]['kind'] | 'custom';

const byKind = new Map<string, (typeof DRINKS)[number]>(DRINKS.map((drink) => [drink.kind, drink]));
/** 自己填的饮品不知道有多浓，先按滤泡咖啡和奶茶中间估：250 mL 约 100 mg。 */
const CUSTOM_PER100 = 40;
export const drinkArt = (kind: string): string => byKind.get(kind)?.art ?? (kind === 'water' ? 'drink-water' : '');
/** 一杯大约多少毫克，取整到 1。 */
export const drinkCaffeine = (kind: string, ml: number): number => Math.round(((kind === 'custom' ? CUSTOM_PER100 : byKind.get(kind)?.per100 ?? 0) * ml) / 100);

/** 吸收速率（每小时）：半衰期 5 小时时约 45 分钟到峰值。 */
const ABSORB = 5;
/** 以前自己填的只记了毫克，没有毫升：倒推一个大概。 */
export const customMl = (mg: number): number => Math.max(10, Math.round((mg * 100) / CUSTOM_PER100 / 10) * 10);

export interface Dose { at: number; mg: number }

/** `now`（毫秒时间戳）时身体里还剩多少毫克。 */
export const caffeineLeft = (doses: readonly Dose[], now: number, halfLifeHours: number): number => {
  const clear = Math.LN2 / halfLifeHours;
  return doses.reduce((sum, dose) => {
    const hours = (now - dose.at) / 3_600_000;
    if (hours <= 0) return sum;
    return sum + (dose.mg * ABSORB / (ABSORB - clear)) * (Math.exp(-clear * hours) - Math.exp(-ABSORB * hours));
  }, 0);
};

/** 没有足够的晚上时，曲线画到 23:00。 */
export const FALLBACK_BEDTIME = 23 * 60;
/** 那一天的入睡时刻：午夜以后睡的算到第二天。 */
export const bedtimeOf = (date: string, minutes: number | null): number => {
  const [year, month, day] = date.split('-').map(Number);
  const at = minutes ?? FALLBACK_BEDTIME;
  return new Date(year, month - 1, day + (at < 12 * 60 ? 1 : 0), 0, at).getTime();
};

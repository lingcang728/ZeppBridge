/* 数字滚轮：一只十面的鼓，一面一个数字，从上往下转。这里只算从哪转到哪，动画在 AgeReels.vue。
 * 停下来的数只由估算年龄决定，不掷骰子。 */
/** 年龄拆成滚轮上的数字，至少两位。 */
export const reelDigits = (age: number): number[] => [...String(Math.max(0, Math.round(age))).padStart(2, '0')].map(Number);

/** 从此刻朝前的 `from`（转到一半时带小数；`null` = 停在「–」，按 0 那一面算）转到 `to`：至少转 `turns` 整圈。
 *  返回起步时朝前的是第几面，一路减到 `to`。 */
export const reelStart = (from: number | null, to: number, turns = 1): number => to + 10 * turns + ((((from ?? 0) - to) % 10) + 10) % 10;

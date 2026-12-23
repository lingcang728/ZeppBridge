/* 数字滚轮：一条竖着的带子，一行一个数字，往下滚，停在最上面那一行。这里只算带子上有哪些数、从哪一行起步，
 * 动画在 AgeReels.vue。停下来的数只由估算年龄决定，不掷骰子。 */
/** 年龄拆成滚轮上的数字，至少两位。 */
export const reelDigits = (age: number): number[] => [...String(Math.max(0, Math.round(age))).padStart(2, '0')].map(Number);

const wrap = (value: number) => ((value % 10) + 10) % 10;
/** 从此刻的 `from`（滚到一半时带小数；`null` = 停在「–」）滚到 `to`：转 `turns` 整圈，第 `start` 行就是此刻看到的画面。 */
export const reelPath = (from: number | null, to: number, turns = 1): { start: number; rows: (number | null)[] } => {
  const start = 10 * turns + (from === null ? 0 : wrap(from - to));
  const rows: (number | null)[] = Array.from({ length: Math.ceil(start) + 1 }, (_, row) => wrap(to + row));
  if (from === null) rows[rows.length - 1] = null;
  return { start, rows };
};

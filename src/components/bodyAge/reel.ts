/* 老虎机的滚轮：一条竖着的长带子，一行一个字，往下滚。只算停在哪一行，动画在 SlotMachine.vue。
 * 停的位置只由估算年龄决定，不掷骰子。 */
/** 数字行有这么多，0–9 循环；多出来的两行放「?」「–」和它下面的空行。 */
export const DIGIT_ROWS = 50;
export const MARK_ROW = DIGIT_ROWS;

/** 年龄拆成滚轮上的数字，至少两位。 */
export const reelDigits = (age: number): number[] => [...String(Math.max(0, Math.round(age))).padStart(2, '0')].map(Number);
/** 停着的时候在哪一行；`null` = 停在「?」或「–」。 */
export const restRow = (digit: number | null): number => (digit === null ? MARK_ROW : digit);
/** 带子从此刻的位置滚到这个数：起点换到最下面一段里同一个数字的那一行，看上去没动，前面就有足够的路可滚。 */
export const spinRows = (from: number, digit: number): { start: number; end: number } => ({
  start: from >= MARK_ROW ? from : DIGIT_ROWS - 10 + (((from % 10) + 10) % 10),
  end: digit,
});
/** 带子上每一行的字。`mark` 是停在最下面那行时显示的。 */
export const stripOf = (mark: string): string[] => [...Array.from({ length: DIGIT_ROWS }, (_, row) => String(row % 10)), mark, ''];

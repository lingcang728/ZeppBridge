/** 岁数怎么写。六项取一位小数以后加起来仍然等于总差，不会出现「各项相加差 0.1」。 */
import { formatNumber } from '../../lib/format';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';

/** 平时说年龄说的是整岁：35.9 岁是 35。 */
export const wholeAge = (age: number): number => Math.floor(age + 1e-9);

/** 每一面显示几岁（一位小数）：先各自舍去，余下的 0.1 按被舍掉的多少补给最亏的那几面。 */
export const shownYears = (report: BodyAgeReport | null): Map<AgeFactor, number> => {
  const counted = (report?.factors ?? []).filter((one) => one.years !== null);
  const total = Math.round(counted.reduce((sum, one) => sum + one.years!, 0) * 10);
  const rows = counted.map((one) => {
    const tenths = Math.floor(one.years! * 10);
    return { factor: one.factor, tenths, rest: one.years! * 10 - tenths };
  });
  let left = total - rows.reduce((sum, row) => sum + row.tenths, 0);
  for (const row of [...rows].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    row.tenths += 1;
    left -= 1;
  }
  return new Map(rows.map((row) => [row.factor, row.tenths / 10]));
};

/** 「−1.2」「+0.3」「0.0」。 */
export const signedYears = (years: number): string => {
  const rounded = Math.round(years * 10) / 10;
  const text = formatNumber(Math.abs(rounded), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return rounded < 0 ? `−${text}` : rounded > 0 ? `+${text}` : text;
};
export const plainYears = (years: number): string => formatNumber(Math.abs(years), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 页面上写的三个数：实际、总差、估算，都是一位小数，并且相减正好对得上。 */
export const shownAges = (report: BodyAgeReport | null): { actual: number; difference: number; estimated: number } | null => {
  if (report?.status !== 'ready' || report.actualAge === null) return null;
  const tenths = (value: number) => Math.round(value * 10);
  const actual = tenths(report.actualAge);
  const difference = [...shownYears(report).values()].reduce((sum, one) => sum + tenths(one), 0);
  return { actual: actual / 10, difference: difference / 10, estimated: (actual + difference) / 10 };
};
export const ageText = (age: number): string => formatNumber(age, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** 把「29.4 岁」拆成数字和前后的单位，数字好单独放大。 */
export const splitUnit = (write: (value: string) => string): [string, string] => { const [before = '', after = ''] = write('\u0000').split('\u0000'); return [before.trim(), after.trim()]; };

/* 年度回顾什么时候出现：12 月 15 日起看今年（和年轮页同一天换年），一直邀请到第二年 1 月底。 */
export const RECAP_FROM_DAY = 15;

const parts = (today: string) => today.split('-').map(Number) as [number, number, number];

/** 默认回顾哪一年。 */
export const recapYear = (today: string): number => {
  const [year, month, day] = parts(today);
  return month === 12 && day >= RECAP_FROM_DAY ? year : year - 1;
};

/** 概览上要不要放请柬。 */
export const recapSeason = (today: string): boolean => {
  const [, month, day] = parts(today);
  return month === 1 || (month === 12 && day >= RECAP_FROM_DAY);
};

/* 岁数的横轴：估算范围、估算和实际都落在里面，两头至少各留一岁，刻度按 5 岁一格。 */
export const ageDomain = (values: readonly number[]): { low: number; high: number; ticks: number[] } => {
  const low = Math.floor((Math.min(...values) - 1) / 5) * 5;
  const high = Math.ceil((Math.max(...values) + 1) / 5) * 5;
  const step = high - low > 40 ? 10 : 5;
  const first = Math.ceil(low / step) * step;
  return { low, high, ticks: Array.from({ length: Math.floor((high - first) / step) + 1 }, (_, index) => first + index * step) };
};

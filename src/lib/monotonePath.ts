/**
 * 过每一个点的平滑曲线（Fritsch–Carlson 单调三次）。
 * 相邻两点之间不会冲出这两点的高低：数据里没有的高点和低点，线上也不会有。
 */
export const monotonePath = (points: ReadonlyArray<{ x: number; y: number }>): string => {
  const n = points.length;
  if (n < 2) return '';
  const slope = Array.from({ length: n - 1 }, (_, i) => (points[i + 1]!.y - points[i]!.y) / ((points[i + 1]!.x - points[i]!.x) || 1));
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    // 两边一升一降（或有一边是平的）：这里就是拐点，切线放平。
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let path = `M${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const from = points[i]!;
    const to = points[i + 1]!;
    const third = (to.x - from.x) / 3;
    path += ` C${(from.x + third).toFixed(1)} ${(from.y + tangent[i]! * third).toFixed(1)} ${(to.x - third).toFixed(1)} ${(to.y - tangent[i + 1]! * third).toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  }
  return path;
};

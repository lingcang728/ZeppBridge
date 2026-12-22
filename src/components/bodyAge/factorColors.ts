/** 六项的颜色：让你年轻的更亮，偏老的更暗；没有计入的是灰。机器上的灯、概览小卡、六个格子用同一份。 */
import type { AgeFactor, AgeFactorReport, BodyAgeReport } from '../../types/bodyAge';
import { resolvedTheme } from '../../composables/useTheme';
import { ageFaceColor } from '../../lib/metricTone';

export const FACTORS: readonly AgeFactor[] = ['sleep', 'steps', 'aerobic', 'strength', 'vo2max', 'resting_hr'];

/** 类别色占几成：−1.2 岁起最亮，+1.2 岁起最暗。 */
export const brightness = (years: number | null): number => Math.min(1, Math.max(0.52, 0.78 - (years ?? 0) * 0.2));

export const faceFill = (one: Pick<AgeFactorReport, 'factor' | 'status' | 'years'> | undefined): string => {
  if (!one || one.status !== 'counted') return 'color-mix(in srgb, var(--ink) 15%, var(--surface))';
  const under = resolvedTheme.value === 'light' ? 'var(--subtle)' : 'var(--canvas)';
  return `color-mix(in srgb, ${ageFaceColor(one.factor)} ${Math.round(brightness(one.years) * 100)}%, ${under})`;
};

/** 挂在外层的六个变量：`--face-sleep` 之类。 */
export const faceVars = (report: BodyAgeReport | null): Record<string, string> => Object.fromEntries(
  FACTORS.map((factor) => [`--face-${factor}`, faceFill(report?.factors.find((one) => one.factor === factor))]),
);

/** 老虎机自己的颜色：它是一件东西，深浅主题下是同一台。 */
export const MACHINE = {
  '--body-top': '#f0795a', '--body': '#dc5740', '--body-low': '#b23e31', '--trim': '#fdeed0', '--trim-low': '#e3c99a',
  '--drum': '#fffaf0', '--drum-ink': '#2a2320', '--well': '#3a1a16', '--metal': '#d9dde3', '--metal-low': '#8d949e', '--ball': '#ffc64d', '--ball-low': '#e0932a',
};

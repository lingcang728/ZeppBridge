/* 杠铃上挂片：有哪些片、挂到多重、怎么凑。没有界面。
 * 长度都用「米」，和出图时的尺寸一致（26 度侧视，见 components/today/strength/BarStage.vue）。 */
import type { WeightUnit } from './logDraft';

export interface PlateKind { value: number; radius: number; depth: number }

export const PLATES: Record<WeightUnit, readonly PlateKind[]> = {
  kg: [{ value: 20, radius: 0.225, depth: 0.044 }, { value: 10, radius: 0.18, depth: 0.036 }, { value: 5, radius: 0.14, depth: 0.029 }, { value: 2.5, radius: 0.11, depth: 0.023 }, { value: 1.25, radius: 0.088, depth: 0.019 }],
  lb: [{ value: 45, radius: 0.225, depth: 0.042 }, { value: 25, radius: 0.18, depth: 0.036 }, { value: 10, radius: 0.14, depth: 0.029 }, { value: 5, radius: 0.11, depth: 0.023 }, { value: 2.5, radius: 0.088, depth: 0.019 }],
};
export const BAR_WEIGHT: Record<WeightUnit, number> = { kg: 20, lb: 45 };
/** 片从哪里排起、套筒到哪里为止（离杠中心多远）。 */
export const SLEEVE_START = 0.427;
export const SLEEVE_END = 0.8;
/** 两片之间留的缝。 */
export const PLATE_GAP = 0.0015;

export const plateOf = (unit: WeightUnit, value: number): PlateKind => PLATES[unit].find((plate) => plate.value === value) ?? PLATES[unit][0]!;
const lengthOf = (unit: WeightUnit, stack: readonly number[]) => stack.reduce((sum, value) => sum + plateOf(unit, value).depth + PLATE_GAP, 0);
/** 套筒上还塞不塞得下这一片。 */
export const plateFits = (unit: WeightUnit, stack: readonly number[], value: number) => SLEEVE_START + lengthOf(unit, [...stack, value]) <= SLEEVE_END;
export const stackWeight = (unit: WeightUnit, stack: readonly number[]) => BAR_WEIGHT[unit] + 2 * stack.reduce((sum, value) => sum + value, 0);

/** 每边挂哪几片能到这个重量：从重到轻凑；凑不出的零头不挂，塞不下就到此为止。 */
export const platesFor = (unit: WeightUnit, weight: number): number[] => {
  const stack: number[] = [];
  let left = (weight - BAR_WEIGHT[unit]) / 2;
  for (const { value } of PLATES[unit]) {
    while (left >= value - 1e-6 && plateFits(unit, stack, value)) { stack.push(value); left -= value; }
  }
  return stack;
};

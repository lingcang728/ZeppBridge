/* 六项固定的先后和各自的颜色：和概览上同一个指标的颜色一样。 */
import type { AgeFactor } from '../../types/bodyAge';
import { metricColor } from '../../lib/metricTone';

export const FACTORS: readonly AgeFactor[] = ['sleep', 'steps', 'aerobic', 'strength', 'vo2max', 'resting_hr'];

const METRIC: Record<AgeFactor, string> = { sleep: 'sleep_duration', steps: 'steps', aerobic: 'active_calories', strength: 'intake_fat_g', vo2max: 'spo2', resting_hr: 'resting_hr' };
/** 每一项的实物图。 */
export const FACTOR_ART: Record<AgeFactor, string> = { sleep: 'night-moon', steps: 'sport-run-figure', aerobic: 'body-aerobic', strength: 'gear-dumbbell', vo2max: 'body-lungs', resting_hr: 'body-heart' };
export const factorTone = (factor: AgeFactor): string => metricColor(METRIC[factor]);
/** 结果的颜色：更年轻是绿，更大是橙，没有结果是睡眠那种蓝。 */
export const resultTone = (difference: number | null): string => metricColor(difference === null ? 'sleep_duration' : difference > 0 ? 'intake_calories' : 'vo2max');

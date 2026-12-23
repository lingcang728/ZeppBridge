/* 揭晓时六项一件件拼上去：尺子上的段和下面那张卡的岁数用同一个先后，同一刻亮。 */
import { paced } from '../../lib/motion/timing';
import type { AgeFactor } from '../../types/bodyAge';

export const SEGMENT_GAP_MS = paced(130);
/** 影响大的先拼。没有影响的（0 岁）在尺子上没有段，跟在最后。 */
export const assembleOrder = (years: ReadonlyMap<AgeFactor, number>): AgeFactor[] => [...years].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([factor]) => factor);

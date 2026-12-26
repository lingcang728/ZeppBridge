import { ref } from 'vue';
import { readDefaultExportFormat } from '../../lib/exportScope';
import { seenChapters } from '../../lib/tour/sandbox';

/* 卡头那句状态和卡里的开关读同一份：在卡里改了，卡头当场跟着变。 */
export const defaultExportFormat = ref(readDefaultExportFormat());
export const seenTours = ref(seenChapters());

/** 别处（引导、别的窗口）可能改过：回到设置页、换一张卡时重读一次。 */
export const refreshCardFacts = (): void => {
  defaultExportFormat.value = readDefaultExportFormat();
  seenTours.value = seenChapters();
};

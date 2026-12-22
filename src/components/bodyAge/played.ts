/** 哪一份结果已经拉过：截止日和设置都一样就算拉过。只记在本机。 */
import { ref } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';

const KEY = 'zeppbridge-body-age-played';
const stampOf = (report: BodyAgeReport) => [report.modelVersion, report.asOf, JSON.stringify(report.settings)].join('|');
const read = (): string | null => { try { return localStorage.getItem(KEY); } catch { return ''; } };
const stamp = ref<string | null>(read());

/** `first`：从没拉过，先不揭晓；`fresh`：数字更新了，提示再拉一次；`seen`：拉过了。 */
export const resultState = (report: BodyAgeReport): 'first' | 'fresh' | 'seen' => (stamp.value === null ? 'first' : stamp.value === stampOf(report) ? 'seen' : 'fresh');
export const markPlayed = (report: BodyAgeReport): void => {
  stamp.value = stampOf(report);
  try { localStorage.setItem(KEY, stamp.value); } catch { /* 存不了就是下次再提示一遍 */ }
};

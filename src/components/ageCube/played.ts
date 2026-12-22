/** 哪一份结果已经放过动画：截止日和设置都一样就算放过。只记在本机。 */
import type { BodyAgeReport } from '../../types/bodyAge';

const KEY = 'zeppbridge-age-cube-played';
const stampOf = (report: BodyAgeReport) => [report.modelVersion, report.asOf, JSON.stringify(report.settings)].join('|');

export const hasPlayed = (report: BodyAgeReport): boolean => {
  try { return localStorage.getItem(KEY) === stampOf(report); } catch { return true; }
};
export const markPlayed = (report: BodyAgeReport): void => {
  try { localStorage.setItem(KEY, stampOf(report)); } catch { /* 存不了就是下次再放一遍 */ }
};

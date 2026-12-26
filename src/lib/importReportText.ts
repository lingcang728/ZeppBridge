/* 导入报告的一行字（运动页「从别处导入」）。 */
import type { ImportReport } from '../types/imports';

export interface ImportReportWords {
  added: (n: number) => string;
  nothingNew: string;
  duplicates: (n: number) => string;
  unreadable: (n: number) => string;
  /** 下面三项只有训记会出现。 */
  refreshed?: (n: number) => string;
  filled?: (n: number) => string;
  failedDays?: (n: number) => string;
}

export const importReportText = (report: ImportReport, words: ImportReportWords): string => {
  const parts: string[] = [];
  if (report.added) parts.push(words.added(report.added));
  if (report.refreshed && words.refreshed) parts.push(words.refreshed(report.refreshed));
  if (report.filled && words.filled) parts.push(words.filled(report.filled));
  if (!parts.length) parts.push(words.nothingNew);
  if (report.duplicates) parts.push(words.duplicates(report.duplicates));
  if (report.unreadable) parts.push(words.unreadable(report.unreadable));
  if (report.failed_days && words.failedDays) parts.push(words.failedDays(report.failed_days));
  return parts.join(' · ');
};

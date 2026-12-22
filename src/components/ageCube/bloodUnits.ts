/** 化验单上的写法和存下来的单位之间换算：存的一律是国际单位，CRP 两边都用 mg/L。 */
import { formatNumber } from '../../lib/format';
import type { LabValues } from '../../types/bodyAge';

export type LabKey = keyof LabValues;
export type LabUnits = 'si' | 'us';
export interface LabField { key: LabKey; si: string; us: string; /** 美制读数乘上它等于国际单位。 */ factor: number; /** 占位的例子，国际单位。 */ example: number }

export const LAB_FIELDS: readonly LabField[] = [
  { key: 'albuminGL', si: 'g/L', us: 'g/dL', factor: 10, example: 45 },
  { key: 'creatinineUmolL', si: 'µmol/L', us: 'mg/dL', factor: 88.42, example: 75 },
  { key: 'glucoseMmolL', si: 'mmol/L', us: 'mg/dL', factor: 1 / 18.016, example: 5.0 },
  { key: 'crpMgL', si: 'mg/L', us: 'mg/L', factor: 1, example: 0.8 },
  { key: 'lymphocytePct', si: '%', us: '%', factor: 1, example: 32 },
  { key: 'mcvFl', si: 'fL', us: 'fL', factor: 1, example: 90 },
  { key: 'rdwPct', si: '%', us: '%', factor: 1, example: 13 },
  { key: 'alpUL', si: 'U/L', us: 'U/L', factor: 1, example: 65 },
  { key: 'wbc10e9L', si: '10⁹/L', us: '10³/µL', factor: 1, example: 5.8 },
];

/** 认逗号小数；化验单上的「<0.5」按 0.5 记。空的、不是数的返回 null。 */
export const parseLab = (text: string): number | null => {
  const clean = text.trim().replace(/^[<≤]\s*/, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
};
/** 小数点跟着界面语言走，填的时候两种都认。 */
const tidy = (value: number) => formatNumber(value, { useGrouping: false, maximumSignificantDigits: 4 });
export const shownLab = (value: number, field: LabField, units: LabUnits): string => tidy(units === 'us' ? value / field.factor : value);
export const storedLab = (value: number, field: LabField, units: LabUnits): number => Number((units === 'us' ? value * field.factor : value).toPrecision(8));

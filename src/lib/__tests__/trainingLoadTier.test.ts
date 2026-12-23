import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../i18n';
import { trainingLoadTierText, trainingLoadZone } from '../trainingLoadTier';

describe('trainingLoadTier', () => {
  beforeEach(() => setLocale('zh'));
  const target = { optimal_min: 261, optimal_max: 607, overreaching: 735 };

  it('按手表给的个人区间归档', () => {
    expect(trainingLoadZone(249, target)).toBe('belowOptimal');
    expect(trainingLoadZone(261, target)).toBe('optimal');
    expect(trainingLoadZone(607, target)).toBe('optimal');
    expect(trainingLoadZone(700, target)).toBe('aboveOptimal');
    expect(trainingLoadZone(735, target)).toBe('overreaching');
    expect(trainingLoadZone(900, { optimal_min: 261, optimal_max: 607 })).toBe('aboveOptimal');
    expect(trainingLoadTierText(300, target)).toBe('最佳区间');
  });

  it('没有读数或没有完整的个人区间就不下结论，不和「比平时低」那一行说反话', () => {
    expect(trainingLoadTierText(null, target)).toBeNull();
    expect(trainingLoadTierText(Number.NaN, target)).toBeNull();
    expect(trainingLoadTierText(409)).toBeNull();
    expect(trainingLoadTierText(409, null)).toBeNull();
    expect(trainingLoadTierText(300, { optimal_min: 607, optimal_max: 261 })).toBeNull();
  });
});

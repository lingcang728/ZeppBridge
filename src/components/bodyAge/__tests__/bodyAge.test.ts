import { describe, expect, it } from 'vitest';
import type { AgeFactor, AgeFactorReport, BodyAgeReport, LabValues } from '../../../types/bodyAge';
import { buildDemoData } from '../../../demo/dataset';
import { createDemoBodyAge } from '../../../demo/bodyAge';
import { shownYears, signedYears, wholeAge } from '../ageNumbers';
import { LAB_FIELDS, parseLab, shownLab, storedLab } from '../bloodUnits';
import { brightness, FACTORS } from '../factorColors';
import { MARK_ROW, reelDigits, restRow, spinRows, stripOf } from '../reel';

const factor = (key: AgeFactor, years: number | null): AgeFactorReport => ({
  factor: key, status: years === null ? 'no_data' : 'counted', years, parts: [], daysUsed: 90, daysFull: 90, daysNeeded: 0, coverage: 1, lastDate: null, curve: [],
});
const reportOf = (years: Array<number | null>) => ({ factors: FACTORS.map((key, index) => factor(key, years[index] ?? null)) } as BodyAgeReport);

describe('slot machine reels', () => {
  it('stop on the real estimate for every age, wherever they start from', () => {
    for (let age = 10; age < 130; age += 1) {
      const digits = reelDigits(age);
      expect(Number(digits.join(''))).toBe(age);
      for (const digit of digits) {
        for (const from of [MARK_ROW, 0, 7, 33.6]) {
          const { start, end } = spinRows(from, digit);
          expect(stripOf('?')[end]).toBe(String(digit));
          expect(start - end).toBeGreaterThan(30);
          if (from < MARK_ROW) expect((start - from) % 10).toBeCloseTo(0, 6);
        }
      }
    }
    expect(stripOf('–')[restRow(null)]).toBe('–');
  });
});

describe('years on the six faces', () => {
  it('add up to the shown total after rounding', () => {
    const report = reportOf([-1.24, -0.44, 0.35, null, -2.34, -0.14]);
    const shown = shownYears(report);
    expect(shown.has('strength')).toBe(false);
    expect([...shown.values()].reduce((sum, one) => sum + one, 0)).toBeCloseTo(-3.8, 6);
    for (const one of report.factors) if (one.years !== null) expect(Math.abs(shown.get(one.factor)! - one.years)).toBeLessThan(0.1);
  });
  it('writes a real minus and no sign on zero', () => {
    expect(signedYears(-1.2)).toMatch(/^−1[.,]2$/);
    expect(signedYears(0.3)).toMatch(/^\+0[.,]3$/);
    expect(signedYears(-0.04)).toMatch(/^0[.,]0$/);
    expect(wholeAge(35.9)).toBe(35);
  });
  it('makes a younger face brighter than an older one', () => {
    expect(brightness(-1)).toBeGreaterThan(brightness(0));
    expect(brightness(0)).toBeGreaterThan(brightness(1));
  });
});

describe('lab values', () => {
  it('round-trips between US and SI units', () => {
    const typical: Record<string, [string, number]> = { albuminGL: ['4.5', 45], creatinineUmolL: ['0.85', 75.157], glucoseMmolL: ['90', 4.99556] };
    for (const [key, [us, si]] of Object.entries(typical)) {
      const field = LAB_FIELDS.find((one) => one.key === key)!;
      const stored = storedLab(parseLab(us)!, field, 'us');
      expect(stored).toBeCloseTo(si, 3);
      expect(shownLab(stored, field, 'us')).toBe(String(Number(us)));
    }
  });
  it('reads decimal commas and detection limits, and refuses anything else', () => {
    expect(parseLab(' 4,5 ')).toBe(4.5);
    expect(parseLab('<0.5')).toBe(0.5);
    for (const text of ['', '-3', '4.5 g', '1.2.3']) expect(parseLab(text)).toBeNull();
  });
});

describe('demo backend', () => {
  const demo = createDemoBodyAge(buildDemoData(new Date('2026-12-22T12:00:00')));
  const overview = () => demo.body_age_overview!({}) as import('../../../types/bodyAge').BodyAgeOverview;
  it('adds up, leaves strength out until asked, and follows the settings', () => {
    const first = overview();
    expect(first.report.status).toBe('ready');
    expect(first.report.factors.reduce((sum, one) => sum + (one.years ?? 0), 0)).toBeCloseTo(first.report.differenceYears!, 6);
    expect(first.report.factors.find((one) => one.factor === 'strength')!.status).toBe('unconfirmed');
    void demo.body_age_save_settings!({ settings: { ...first.settings, strengthConfirmed: true, excluded: ['sleep'] } });
    const next = overview();
    expect(next.report.factors.find((one) => one.factor === 'strength')!.status).toBe('counted');
    expect(next.report.factors.find((one) => one.factor === 'sleep')!.years).toBeNull();
  });
  it('keeps one blood test per day', () => {
    const { values } = overview().bloodTests[0]!;
    void demo.blood_test_save!({ drawnOn: '2026-12-01', values: values satisfies LabValues });
    void demo.blood_test_save!({ drawnOn: '2026-12-01', values });
    expect(overview().bloodTests.map((test) => test.drawnOn)[0]).toBe('2026-12-01');
    expect(overview().bloodTests).toHaveLength(2);
    expect(overview().bloodTests[0]!.bloodAge).toBeGreaterThan(20);
  });
});

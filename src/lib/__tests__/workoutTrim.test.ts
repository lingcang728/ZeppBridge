import { describe, expect, it } from 'vitest';
import { isTrimmed, moveHandle, trimColumn, trimCurve } from '../workoutTrim';

const t0 = Date.parse('2026-01-05T08:00:00Z');
const whole = { start: t0, end: t0 + 600_000 };

describe('moveHandle', () => {
  it('stays inside the recording and keeps at least a minute', () => {
    expect(moveHandle(whole, whole, 'start', t0 - 5000)).toEqual(whole);
    expect(moveHandle(whole, whole, 'start', t0 + 900_000).start).toBe(whole.end - 60_000);
    expect(moveHandle({ start: t0 + 120_000, end: whole.end }, whole, 'end', t0).end).toBe(t0 + 180_000);
  });
  it('lands on whole seconds', () => {
    expect(moveHandle(whole, whole, 'start', t0 + 30_400).start).toBe(t0 + 30_000);
  });
});

it('a range equal to the recording is not a trim', () => {
  expect(isTrimmed(whole, whole)).toBe(false);
  expect(isTrimmed({ start: t0 + 1000, end: whole.end }, whole)).toBe(true);
});

describe('trimCurve', () => {
  const samples = (value: (i: number) => number | null, skip: (i: number) => boolean = () => false) =>
    Array.from({ length: 601 }, (_, i) => i).filter((i) => !skip(i))
      .map((i) => ({ timestamp: new Date(t0 + i * 1000).toISOString(), speed: null, heart_rate: value(i) }));
  it('uses the first column that has data', () => {
    expect(trimColumn(samples(() => 120))).toBe('heart_rate');
    expect(trimColumn([])).toBeNull();
    expect(trimCurve([], whole)).toEqual([]);
  });
  it('draws one line for continuous data and breaks at a long gap', () => {
    expect(trimCurve(samples((i) => 100 + i / 10), whole)).toHaveLength(1);
    expect(trimCurve(samples((i) => 100 + i / 10, (i) => i > 200 && i < 400), whole)).toHaveLength(2);
  });
  it('bridges sparse samples', () => {
    expect(trimCurve(samples((i) => 100 + i / 10, (i) => i % 30 !== 0), whole)).toHaveLength(1);
  });
  it('a flat column is a flat line, not NaN', () => {
    expect(trimCurve(samples(() => 120), whole)[0]).not.toMatch(/NaN/);
  });
});

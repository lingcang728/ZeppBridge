import { describe, expect, it } from 'vitest';
import { fixedAxis } from '../chartAxisMode';

describe('fixedAxis', () => {
  it('keeps the same range whatever the data', () => {
    expect(fixedAxis('heart', [118, 122, 130])).toEqual({ min: 40, max: 200, interval: 40 });
    expect(fixedAxis('heart', [90, 181])).toEqual({ min: 40, max: 200, interval: 40 });
  });
  it('widens by whole steps instead of cutting data off', () => {
    expect(fixedAxis('heart', [36, 204])).toEqual({ min: 0, max: 240, interval: 40 });
    expect(fixedAxis('cadence', [250])).toEqual({ min: 0, max: 300, interval: 60 });
  });
});

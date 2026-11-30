import { describe, expect, it } from 'vitest';
import { needsAdvanced } from '../advancedOnly';

describe('needsAdvanced', () => {
  it.each(['hrv', 'hrv_rmssd', 'readiness', 'stress', 'spo2', 'training_load', 'vo2max'])('%s greys out with official authorization alone', (metric) => {
    expect(needsAdvanced(metric, 'official', false)).toBe(true);
  });

  it.each(['legacy', 'both', 'none', undefined])('never greys out when the source is %s', (source) => {
    expect(needsAdvanced('hrv', source, false)).toBe(false);
  });

  it('keeps showing readings already in the library', () => {
    expect(needsAdvanced('hrv', 'official', true)).toBe(false);
  });

  it.each(['resting_hr', 'steps', 'sleep_score', 'weight', 'body_fat_rate'])('%s is never blamed on the missing connection', (metric) => {
    expect(needsAdvanced(metric, 'official', false)).toBe(false);
  });
});

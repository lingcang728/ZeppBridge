import { describe, expect, it } from 'vitest';
import { detailNotFetched, expectsRoute } from '../workoutGps';

describe('workoutGps', () => {
  it('only blames the cloud for a missing route once the details have arrived', () => {
    for (const status of ['pending', 'request_failed', 'parse_failed']) expect(detailNotFetched(status)).toBe(true);
    for (const status of ['persisted', 'empty_from_cloud', 'unavailable', null, undefined]) expect(detailNotFetched(status)).toBe(false);
  });

  it('expects a route from outdoor workouts with a distance', () => {
    expect(expectsRoute('cross_country_skiing', 16588)).toBe(true);
    expect(expectsRoute('treadmill', 5000)).toBe(false);
    expect(expectsRoute('strength', null)).toBe(false);
  });
});

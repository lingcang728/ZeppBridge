import { beforeEach, describe, expect, it, vi } from 'vitest';

const getWorkoutPage = vi.hoisted(() => vi.fn());
vi.mock('../bridge', () => ({ backend: { getWorkoutPage } }));

import { workoutsSince } from '../workoutsSince';

/** 一天一条，新的在前。 */
const all = Array.from({ length: 250 }, (_, i) => ({ workout_id: String(i), start_time: new Date(2026, 11, 20 - i, 8).toISOString() }));

describe('workoutsSince', () => {
  beforeEach(() => {
    getWorkoutPage.mockReset();
    getWorkoutPage.mockImplementation(async (limit: number, offset: number) => ({ items: all.slice(offset, offset + limit), total: all.length }));
  });

  it('keeps paging until the requested day is covered', async () => {
    const list = await workoutsSince('2026-08-01');
    expect(getWorkoutPage).toHaveBeenCalledTimes(2);
    expect(list).toHaveLength(200);
  });

  it('stops at the end of the library', async () => {
    expect(await workoutsSince('2020-01-01')).toHaveLength(250);
  });
});

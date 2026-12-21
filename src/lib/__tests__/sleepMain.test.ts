import { describe, expect, it } from 'vitest';
import { pickLatestMainSleep } from '../sleepMain';
import type { SleepSession } from '../../types';

const makeSleep = (overrides: Partial<SleepSession>): SleepSession => ({
  sleep_id: 'sleep-1',
  start_time: '2026-12-17T00:53:00+08:00',
  end_time: '2026-12-17T10:14:00+08:00',
  score: 83,
  duration_minutes: 519,
  deep_minutes: 80,
  light_minutes: 293,
  rem_minutes: 146,
  awake_minutes: 42,
  source_scope: 'device',
  ...overrides,
});

describe('pickLatestMainSleep', () => {
  it('picks the longest session on the latest wake day even when a shorter one ended later', () => {
    const afternoon = makeSleep({
      sleep_id: 'official:afternoon',
      start_time: '2026-12-17T11:15:00+08:00',
      end_time: '2026-12-17T16:42:00+08:00',
      score: 56,
      duration_minutes: 327,
      source_scope: 'user_fused',
    });
    const night = makeSleep({
      sleep_id: 'band:night',
      start_time: '2026-12-17T00:53:00+08:00',
      end_time: '2026-12-17T10:14:00+08:00',
      score: 83,
      duration_minutes: 519,
      source_scope: 'device',
    });
    const previousDay = makeSleep({
      sleep_id: 'official:prev',
      start_time: '2026-12-16T00:26:00+08:00',
      end_time: '2026-12-16T08:25:00+08:00',
      score: 67,
      duration_minutes: 600,
      source_scope: 'user_fused',
    });

    expect(pickLatestMainSleep([afternoon, night, previousDay])?.sleep_id).toBe('band:night');
  });

  it('breaks duration ties by source_scope then latest end_time', () => {
    const earlier = makeSleep({
      sleep_id: 'band:a',
      end_time: '2026-12-17T08:00:00+08:00',
      duration_minutes: 300,
      source_scope: 'device',
    });
    const fused = makeSleep({
      sleep_id: 'official:b',
      end_time: '2026-12-17T15:00:00+08:00',
      duration_minutes: 300,
      source_scope: 'user_fused',
    });

    expect(pickLatestMainSleep([earlier, fused])?.sleep_id).toBe('official:b');
  });

  it('returns null for an empty list', () => {
    expect(pickLatestMainSleep([])).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { deviceRecords } from '../deviceRecords';
import type { SleepSession, Workout } from '../../types';

const run = (id: string, day: string, extra: Partial<Workout>): Workout => ({
  workout_id: id, workout_type: 'running', start_time: `${day}T08:00:00Z`, end_time: `${day}T09:00:00Z`, source_scope: 'device', ...extra,
} as Workout);
const night = (day: string, device_id?: string, hour = '06'): SleepSession => ({
  sleep_id: `${day}${hour}${device_id}`, start_time: `${day}T0${Number(hour) - 5}:00:00Z`, end_time: `${day}T${hour}:00:00Z`, duration_minutes: 300, source_scope: 'device', device_id,
});

describe('deviceRecords', () => {
  it('counts a device under both of its identifiers, whatever their case', () => {
    const found = deviceRecords({ device_id: 'AA01', serial: 'SN9' }, [run('1', '2026-01-05', { device_id: 'aa01' }), run('2', '2026-01-06', { device_id: 'BB02' })],
      [night('2026-01-07', 'sn9'), night('2026-01-08', 'BB02'), night('2026-01-09')]);
    expect([found?.workouts, found?.nights, found?.days]).toEqual([1, 1, 2]);
  });

  it('recognises an unbound watch by its model code, then claims its sleep through those workouts', () => {
    const found = deviceRecords({ device_id: '61' }, [run('1', '2025-01-05', { device_id: 'OLD1', zepp_source: 'run.61.huami.com' }), run('2', '2025-01-06', { zepp_source: 'run.mifit.huami.com' })],
      [night('2025-01-07', 'OLD1')]);
    expect([found?.workouts, found?.nights]).toEqual([1, 1]);
  });

  it('puts every record into one bucket and says nothing for a device without records', () => {
    const workouts = [run('1', '2025-01-31', { device_id: 'A' }), run('2', '2025-12-31', { device_id: 'A' })];
    const found = deviceRecords({ device_id: 'A' }, workouts, [night('2025-06-01', 'A')])!;
    expect(found.unit).toBe('month');
    expect(found.buckets.reduce((sum, one) => sum + one.workouts + one.nights, 0)).toBe(3);
    expect(deviceRecords({ device_id: 'B' }, workouts, [])).toBeNull();
    expect(deviceRecords({}, workouts, [])).toBeNull();
  });
});

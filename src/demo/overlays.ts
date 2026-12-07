import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import type { HiddenSleep, SleepSession, SleepStageSlice, Workout, WorkoutTrim } from '../types';
import { groupNaps } from '../lib/sleepNaps';

/** 演示里的数据清洗：隐藏小睡、裁掉运动头尾，只改这一页的示例数据，撤销后原样回来。 */
export const createDemoOverlays = (data: DemoData, napStages: (sleepId: string) => SleepStageSlice[]): Record<string, DemoHandler> => {
  const naps = new Map<string, HiddenSleep>();
  const wholes = new Map<string, { session: SleepSession; row: HiddenSleep }>();
  const trims = new Map<string, Workout>();
  const key = (sleepId: string, napStart: string) => `${sleepId}|${Date.parse(napStart)}`;
  const shownNaps = (sleepId: string) => groupNaps(napStages(sleepId)).filter(nap => !naps.has(key(sleepId, nap.start))).flatMap(nap => nap.slices);
  const stamp = () => new Date().toISOString();
  return {
    get_sleep_nap_stages: a => shownNaps(String(a.sleepId)),
    set_sleep_hidden: a => {
      const sleepId = String(a.sleepId), napStart = a.napStart == null ? null : String(a.napStart);
      if (napStart) {
        if (!a.hidden) { naps.delete(key(sleepId, napStart)); return null; }
        const nap = groupNaps(napStages(sleepId)).find(group => Date.parse(group.start) === Date.parse(napStart));
        if (!nap) throw Object.assign(new Error('Unknown sample nap'), { code: 'err.sleep.not_found' });
        naps.set(key(sleepId, napStart), { sleepId, napStart: nap.start, startTime: nap.start, endTime: nap.end, hiddenAt: stamp() });
        return null;
      }
      const back = wholes.get(sleepId);
      if (!a.hidden) {
        if (back) { data.sleeps.push(back.session); data.sleeps.sort((x, y) => y.start_time.localeCompare(x.start_time)); wholes.delete(sleepId); }
        return null;
      }
      const index = data.sleeps.findIndex(session => session.sleep_id === sleepId);
      if (index < 0) throw Object.assign(new Error('Unknown sample sleep'), { code: 'err.sleep.not_found' });
      const [session] = data.sleeps.splice(index, 1);
      wholes.set(sleepId, { session, row: { sleepId, napStart: null, startTime: session.start_time, endTime: session.end_time, hiddenAt: stamp() } });
      return null;
    },
    list_hidden_sleep: () => [...naps.values(), ...[...wholes.values()].map(item => item.row)].sort((a, b) => b.startTime.localeCompare(a.startTime)),

    trim_workout: a => {
      const workout = data.workouts.find(w => w.workout_id === a.workoutId);
      if (!workout) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' });
      const before = trims.get(workout.workout_id) ?? structuredClone(workout);
      const start = Math.max(Date.parse(String(a.start)), Date.parse(before.start_time));
      const end = Math.min(Date.parse(String(a.end)), Date.parse(before.end_time));
      const whole = Date.parse(before.end_time) - Date.parse(before.start_time);
      if (end - start < 60_000 || whole - (end - start) < 1000) throw Object.assign(new Error('Invalid range'), { code: 'err.trim.invalid_range' });
      const share = (end - start) / whole;
      const distance = before.distance_meters == null ? null : Math.round(before.distance_meters * share);
      const trim: WorkoutTrim = {
        workoutId: workout.workout_id, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(), trimmedAt: stamp(),
        originalStartTime: before.start_time, originalEndTime: before.end_time, originalDistanceM: before.distance_meters ?? null, distanceM: distance,
        keptFields: ['calories', 'training_load', 'training_effect', 'anaerobic_training_effect', 'vo2max', 'rpe'],
      };
      trims.set(workout.workout_id, before);
      Object.assign(workout, {
        start_time: trim.startTime, end_time: trim.endTime, local_trim: trim,
        distance_meters: distance ?? undefined, moving_seconds: before.moving_seconds == null ? null : Math.round(before.moving_seconds * share),
      });
      return trim;
    },
    remove_workout_trim: a => {
      const before = trims.get(String(a.workoutId));
      const workout = data.workouts.find(w => w.workout_id === a.workoutId);
      if (!before || !workout) return false;
      delete workout.local_trim;
      Object.assign(workout, { start_time: before.start_time, end_time: before.end_time, distance_meters: before.distance_meters, moving_seconds: before.moving_seconds });
      trims.delete(before.workout_id);
      return true;
    },

    // 演示里的修正文件只改距离，没有逐组明细。
    get_workout_fit_sets: () => null,
    set_workout_fit_sets: () => null,
  };
};

import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import type { HiddenSleep, SleepSession, SleepStageSlice, SleepVersion, Workout, WorkoutTrim } from '../types';
import { groupNaps } from '../lib/sleepNaps';

/** 演示里的数据清洗：隐藏小睡、裁掉运动头尾，只改这一页的示例数据，撤销后原样回来。 */
export const createDemoOverlays = (data: DemoData, napStages: (sleepId: string) => SleepStageSlice[]): Record<string, DemoHandler> => {
  const naps = new Map<string, HiddenSleep>();
  const wholes = new Map<string, { session: SleepSession; row: HiddenSleep }>();
  const trims = new Map<string, Workout>();
  const key = (sleepId: string, napStart: string) => `${sleepId}|${Date.parse(napStart)}`;
  const shownNaps = (sleepId: string) => groupNaps(napStages(sleepId)).filter(nap => !naps.has(key(sleepId, nap.start))).flatMap(nap => nap.slices);
  const stamp = () => new Date().toISOString();

  const applyTrim = (workout: Workout, startIso: string, endIso: string, trimmedAt: string): WorkoutTrim => {
    const before = trims.get(workout.workout_id) ?? structuredClone(workout);
    const start = Math.max(Date.parse(startIso), Date.parse(before.start_time));
    const end = Math.min(Date.parse(endIso), Date.parse(before.end_time));
    const whole = Date.parse(before.end_time) - Date.parse(before.start_time);
    if (end - start < 60_000 || whole - (end - start) < 1000) throw Object.assign(new Error('Invalid range'), { code: 'err.trim.invalid_range' });
    const share = (end - start) / whole;
    const distance = before.distance_meters == null ? null : Math.round(before.distance_meters * share);
    const trim: WorkoutTrim = {
      workoutId: workout.workout_id, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(), trimmedAt,
      originalStartTime: before.start_time, originalEndTime: before.end_time, originalDistanceM: before.distance_meters ?? null, distanceM: distance,
      keptFields: ['calories', 'training_load', 'training_effect', 'anaerobic_training_effect', 'vo2max', 'rpe'],
    };
    trims.set(workout.workout_id, before);
    Object.assign(workout, {
      start_time: trim.startTime, end_time: trim.endTime, local_trim: trim,
      distance_meters: distance ?? undefined, moving_seconds: before.moving_seconds == null ? null : Math.round(before.moving_seconds * share),
      sample_count: Math.floor((before.moving_seconds == null ? (end - start) / 1000 : Math.round(before.moving_seconds * share)) / 10) + 1,
    });
    return trim;
  };

  /* 预置两项清洗状态：藏起最近一次周六傍晚的浅睡小睡；裁掉一场忘了停表的步行尾巴（均可放回 / 撤销）。 */
  const satSleep = data.sleeps.find(s => new Date(s.end_time).getDay() === 6 && groupNaps(napStages(s.sleep_id)).length >= 2);
  if (satSleep) {
    const eveningNap = groupNaps(napStages(satSleep.sleep_id))[1];
    if (eveningNap) {
      naps.set(key(satSleep.sleep_id, eveningNap.start), {
        sleepId: satSleep.sleep_id, napStart: eveningNap.start, startTime: eveningNap.start, endTime: eveningNap.end,
        hiddenAt: new Date(Date.parse(eveningNap.end) + 25 * 60_000).toISOString(),
      });
    }
  }
  const trimmedWalk = data.workouts.filter(w => w.effective_type === 'walking' && (w.moving_seconds ?? 0) >= 1200)[1];
  if (trimmedWalk) {
    const startMs = Date.parse(trimmedWalk.start_time);
    const endMs = Date.parse(trimmedWalk.end_time);
    const cutEnd = new Date(startMs + Math.round((endMs - startMs) * 0.82)).toISOString();
    applyTrim(trimmedWalk, trimmedWalk.start_time, cutEnd, new Date(endMs + 20 * 60_000).toISOString());
  }

  /* 预置一晚「云端改过」的睡眠：另留着一份早醒的，可以来回换。
     演示里编号不变，换的只是内容。 */
  type VersionFields = Pick<SleepSession, 'start_time' | 'end_time' | 'duration_minutes' | 'score' | 'deep_minutes' | 'light_minutes' | 'rem_minutes' | 'awake_minutes'>;
  const fieldsOf = (s: SleepSession): VersionFields => ({ start_time: s.start_time, end_time: s.end_time, duration_minutes: s.duration_minutes, score: s.score, deep_minutes: s.deep_minutes, light_minutes: s.light_minutes, rem_minutes: s.rem_minutes, awake_minutes: s.awake_minutes });
  const revised = data.sleeps[7];
  const other = revised ? { fields: { ...fieldsOf(revised), end_time: new Date(Date.parse(revised.end_time) - 95 * 60_000).toISOString(), duration_minutes: revised.duration_minutes - 95, light_minutes: (revised.light_minutes ?? 0) - 95, score: Math.max(40, (revised.score ?? 70) - 9) }, latest: false } : null;
  const sleepVersions = (sleepId: string): SleepVersion[] => (other && revised?.sleep_id === sleepId ? [{
    id: 1, startTime: other.fields.start_time, endTime: other.fields.end_time, durationMinutes: other.fields.duration_minutes, score: other.fields.score ?? null,
    fetchedAt: new Date(Date.parse(revised.end_time) + 90 * 60_000).toISOString(), latest: other.latest,
  }] : []);

  return {
    list_sleep_versions: a => sleepVersions(String(a.sleepId)),
    choose_sleep_version: () => {
      if (!other || !revised) throw Object.assign(new Error('Unknown sample version'), { code: 'err.sleep.not_found' });
      const shown = fieldsOf(revised);
      Object.assign(revised, other.fields);
      other.fields = shown as typeof other.fields;
      other.latest = !other.latest;
      return revised.sleep_id;
    },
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
      return applyTrim(workout, String(a.start), String(a.end), stamp());
    },
    remove_workout_trim: a => {
      const before = trims.get(String(a.workoutId));
      const workout = data.workouts.find(w => w.workout_id === a.workoutId);
      if (!before || !workout) return false;
      delete workout.local_trim;
      Object.assign(workout, { start_time: before.start_time, end_time: before.end_time, distance_meters: before.distance_meters, moving_seconds: before.moving_seconds, sample_count: before.sample_count });
      trims.delete(before.workout_id);
      return true;
    },
  };
};

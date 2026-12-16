import { ref, watch, type Ref } from 'vue';
import { isTauri, tauriApi } from './useTauriApi';
import { createLoadSeq } from '../lib/loadSeq';
import type { CourseSession, Workout } from '../types';

/**
 * 同一课程（Zepp 课表的课程名一样）的历次快段与恢复，给「同一课程」卡。
 * 只有带课程名的运动才去读；读不到或出错就当没有，不出这张卡，也不报错——它只是锦上添花。
 */
export function useCourseHistory(workoutId: Ref<string>, workout: Ref<Workout | null>) {
  const sessions = ref<CourseSession[]>([]);
  const seq = createLoadSeq();
  watch(
    () => [workoutId.value, workout.value?.cloud_summary?.course_title ?? ''] as const,
    async ([id, title]) => {
      const current = seq.next();
      sessions.value = [];
      if (!id || !title.trim() || !isTauri()) return;
      try {
        const next = await tauriApi.getWorkoutCourseHistory(id);
        if (seq.isCurrent(current)) sessions.value = next;
      } catch {
        if (seq.isCurrent(current)) sessions.value = [];
      }
    },
    { immediate: true },
  );
  return sessions;
}

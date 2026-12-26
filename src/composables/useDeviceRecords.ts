import { computed, onMounted, ref, shallowRef, watch, type Ref } from 'vue';
import { backend, isDesktop } from '../lib/bridge';
import { deviceRecords } from '../lib/deviceRecords';
import { cached, peek, type Query } from '../lib/readCache';
import { dataRevision } from './sync/state';
import type { DeviceProfile, SleepSession, Workout } from '../types';

const PAGE = 200;
const readAll = async <T>(page: (limit: number, offset: number) => Promise<{ items: T[]; total: number }>): Promise<T[]> => {
  const all: T[] = [];
  for (;;) {
    const { items, total } = await page(PAGE, all.length);
    all.push(...items);
    if (!items.length || all.length >= total) return all;
  }
};

/** 全部运动和睡眠：哪台设备都从这一份里挑，换一台不用重读。 */
const allRecords: Query<{ workouts: Workout[]; sleeps: SleepSession[] }> = {
  key: 'device_records',
  fetch: async () => ({
    workouts: await readAll((limit, offset) => backend.getWorkoutPage(limit, offset)),
    sleeps: await readAll((limit, offset) => backend.getSleepPage(limit, offset)),
  }),
  deps: ['workouts', 'sleep'],
};

export const useDeviceRecords = (profile: Ref<DeviceProfile | null>) => {
  const ready = isDesktop();
  const all = shallowRef(ready ? peek(allRecords)?.value ?? null : null);
  const loading = ref(ready && !all.value);
  const failed = ref(false);
  const load = async () => {
    if (!ready) return;
    try {
      all.value = await cached(allRecords);
      failed.value = false;
    } catch {
      failed.value = !all.value;
    } finally {
      loading.value = false;
    }
  };
  onMounted(load);
  watch(dataRevision, load);
  const records = computed(() => (all.value && profile.value ? deviceRecords(profile.value, all.value.workouts, all.value.sleeps) : null));
  return { records, loading, failed };
};

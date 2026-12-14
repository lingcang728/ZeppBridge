import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import type { ImportBatch, ImportSourceKey } from '../types/imports';
import type { BodyReading, WeighIn } from '../types/bodyEntries';

const BODY_UNITS: Record<string, string> = {
  weight: 'kg', bmi: 'kg/m2', body_fat_rate: '%', body_water_rate: '%', muscle_mass: 'kg', bone_mass: 'kg',
  protein_rate: '%', visceral_fat: 'grade', bmr: 'kcal/day',
};

/** 和后端 normalizer::wellness::BODY_METRICS 的合理范围一致：演示里照样拒掉 121% 的体脂率。 */
const BODY_RANGES: Record<string, [number, number]> = {
  weight: [2, 400], body_fat_rate: [2, 75], body_water_rate: [20, 80], muscle_mass: [5, 120], bone_mass: [0.3, 12],
  protein_rate: [5, 40], visceral_fat: [1, 60], bmr: [500, 5000],
};
const rejected = (code: string) => Object.assign(new Error(code), { code });

/** 演示：称重列表由演示数据里的体重点拼出来（每天早上 7 点一次），录入 / 删除 / 恢复都只改内存。 */
const createDemoBodyEntries = (data: DemoData): Record<string, DemoHandler> => {
  const at = (date: string) => new Date(`${date}T07:00:00`).toISOString();
  const synced: WeighIn[] = (data.metrics.weight ?? []).map((point) => ({
    timestamp: at(point.date),
    readings: Object.keys(BODY_UNITS).flatMap((metric): BodyReading[] => {
      const found = data.metrics[metric]?.find((p) => p.date === point.date);
      return found ? [{ metric, value: found.value, unit: BODY_UNITS[metric] }] : [];
    }),
    manual_batch_id: null,
    hidden: false,
  }));
  const manual: WeighIn[] = [];
  let nextBatch = 1000;
  const list = () => [...manual, ...synced].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return {
    body_weigh_ins: args => structuredClone(list().slice(0, Number(args.limit ?? 30))),
    body_entry_add: args => {
      const given = args.readings as { metric: string; value: number }[];
      const when = new Date(String(args.at));
      if (!given.length) throw rejected('err.body_entry.empty');
      if (when.getTime() > Date.now() + 5 * 60_000) throw rejected('err.body_entry.future');
      if (given.some((r) => !BODY_RANGES[r.metric])) throw rejected('err.body_entry.metric');
      if (given.some((r) => r.value < BODY_RANGES[r.metric]![0] || r.value > BODY_RANGES[r.metric]![1])) throw rejected('err.body_entry.range');
      if (list().some((w) => w.timestamp === when.toISOString() && !w.hidden)) throw rejected('err.body_entry.taken');
      const readings = given.map((r) => ({ ...r, unit: BODY_UNITS[r.metric] ?? '' }));
      const batch = nextBatch++;
      manual.push({ timestamp: new Date(String(args.at)).toISOString(), readings, manual_batch_id: batch, hidden: false });
      return batch;
    },
    body_entry_delete: args => {
      const index = manual.findIndex((w) => w.manual_batch_id === Number(args.batchId));
      if (index < 0) return false;
      manual.splice(index, 1);
      return true;
    },
    body_weigh_in_hide: args => {
      const found = synced.find((w) => w.timestamp === args.timestamp && !w.hidden);
      if (!found) return 0;
      found.hidden = true;
      return found.readings.length;
    },
    body_weigh_in_restore: args => {
      const found = synced.find((w) => w.timestamp === args.timestamp && w.hidden);
      if (!found) return 0;
      found.hidden = false;
      return found.readings.length;
    },
  };
};

/** 演示：最早的三条运动当作一批 Strava 导入；再导入时演示数据里没有新文件，只报「本机已有」。 */
export const createDemoImports = (data: DemoData): Record<string, DemoHandler> => {
  const oldest = [...data.workouts].sort((a, b) => a.start_time.localeCompare(b.start_time)).slice(0, 3);
  const sources = new Map<string, ImportSourceKey>(oldest.map(w => [w.workout_id, 'strava']));
  const batches: ImportBatch[] = oldest.length ? [{
    id: 1, source: 'strava', file_name: 'export_12345678.zip', imported_at: new Date().toISOString(),
    added: oldest.length, duplicates: 2, unreadable: 1, health_added: 0, undone_at: null,
    first_start: oldest[0].start_time, last_start: oldest[oldest.length - 1].start_time,
  }] : [];
  let xunjiKey = false;
  return {
    import_batches: () => structuredClone(batches),
    workout_import_sources: () => Object.fromEntries(sources),
    import_workouts: args => ({ batch_id: null, added: 0, duplicates: (args.paths as string[]).length, unreadable: 0, health_added: 0 }),
    // 训记：演示里没有真的 Key，存了就当有；导入时演示数据里没有新的训练。
    xunji_state: () => ({ has_key: xunjiKey, credential_store_ok: true }),
    xunji_save_key: () => { xunjiKey = true; return null; },
    xunji_forget_key: () => { xunjiKey = false; return null; },
    import_xunji: () => ({ batch_id: null, added: 0, duplicates: 0, unreadable: 0, health_added: 0, refreshed: 0, filled: 0, failed_days: 0 }),
    ...createDemoBodyEntries(data),
    undo_import_batch: args => {
      const batch = batches.find(b => b.id === Number(args.batchId));
      if (!batch || batch.undone_at) return 0;
      const ids = [...sources.keys()];
      for (const id of ids) {
        const index = data.workouts.findIndex(w => w.workout_id === id);
        if (index >= 0) data.workouts.splice(index, 1);
        sources.delete(id);
      }
      batch.undone_at = new Date().toISOString();
      return ids.length;
    },
  };
};

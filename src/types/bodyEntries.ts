/** 体重 / 体成分的本机录入与删除（后端 core::storage::body_entries）。 */

/** 可以手动录入的指标，界面按这个顺序排（和后端 MANUAL_BODY_METRICS 一致）。 */
export const MANUAL_BODY_METRICS = ['weight', 'body_fat_rate', 'muscle_mass', 'body_water_rate', 'bone_mass', 'protein_rate', 'visceral_fat', 'bmr'] as const;
export type ManualBodyMetric = (typeof MANUAL_BODY_METRICS)[number];

export interface BodyReading {
  metric: string;
  value: number;
  unit: string;
}

/** 一次称重：同一时刻的几项读数。 */
export interface WeighIn {
  timestamp: string;
  readings: BodyReading[];
  /** 手动录入的那一次；同步来的是 null。 */
  manual_batch_id: number | null;
  /** 本机删掉了（可以恢复）。 */
  hidden: boolean;
}

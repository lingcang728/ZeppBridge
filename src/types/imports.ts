/** 从别处导入的运动（GPX / FIT / Strava 整包 / Apple 健康 / unstrap 备份 / 训记）。和后端 core::storage::imports 同形。 */

export type ImportSourceKey = 'gpx' | 'fit' | 'strava' | 'apple_health' | 'unstrap' | 'xunji' | 'manual';

/** 训记（力量训练 App）的 Key 存没存（后端 commands/imports.rs 的 XunjiState）。 */
export interface XunjiState {
  has_key: boolean;
  credential_store_ok: boolean;
}

/** Beta 实验室：给 unstrap 的导出包（后端 commands/imports.rs 的 UnstrapExportResult）。 */
export interface UnstrapExportResult {
  path: string;
  workouts: number;
  heart_rate_points: number;
}

/** 关联的 unstrap 备份文件夹（后端 core::storage::unstrap_folder）。 */
export interface UnstrapFolder {
  path: string | null;
  /** 撤销过它导入的某一批之后停下，等用户点「继续」。 */
  paused: boolean;
  last: {
    stamp: { file: string; size: number; modified: number };
    at: string;
    added: number;
    health_added: number;
    failed: boolean;
  } | null;
}

export interface ImportReport {
  /** 一条都没加进来时没有批次。 */
  batch_id: number | null;
  added: number;
  duplicates: number;
  unreadable: number;
  /** 补进来的健康数据条数（只有 unstrap 备份有；本机已有的不算）。 */
  health_added: number;
  /** 换掉了几条上一批导入的同一次运动（训记重导；算在 added 里）。 */
  refreshed?: number;
  /** 把组补进了几条手表运动（训记；算在 added 里）。 */
  filled?: number;
  /** 没拉下来的日期数（训记按天联网拉）；再导一次会补上。 */
  failed_days?: number;
}

export interface ImportBatch {
  id: number;
  source: ImportSourceKey;
  file_name: string | null;
  imported_at: string;
  added: number;
  duplicates: number;
  unreadable: number;
  health_added: number;
  /** 撤销过的批次：运动已删，只留记录。 */
  undone_at: string | null;
  first_start: string | null;
  last_start: string | null;
}

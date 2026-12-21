/*
 * 运动详情页的全局「聚焦时间窗」联动状态（与 useRouteCursor 并列）：
 * - 在心率卡下方的自适应节奏条，或在「分段」卡表格里悬停 / 点击任意一段（间歇 / 公里 / 计圈 / 分程）时写入；
 * - 心率图、配速图、海拔图同步框亮对应时间段的垂直高亮带；
 * - 轨迹卡（本地 SVG 与地图）同步高亮该时间段对应的路线片段。
 * 支持「悬停预览（hover）」与「点击锁定（locked）」分离，切走详情页时自动清空。
 */
import { computed, readonly, ref } from 'vue';
import type { TimeSpan } from '../lib/workoutSignals';

export interface WorkoutFocusSpan {
  /** 区分来源与选中态的唯一键（例如 `rep-2`、`km-4`、`stage-5-8`）。 */
  key: string;
  start: number;
  end: number;
  /** 可选：间歇模式紧跟的恢复段，用于同步框出蓝淡色恢复区间。 */
  secondary?: TimeSpan | null;
  /** 可选：对应的间歇快段序号（0 起）。 */
  repIndex?: number;
}

const hovered = ref<WorkoutFocusSpan | null>(null);
const locked = ref<WorkoutFocusSpan | null>(null);

export const workoutFocusSpan = computed<WorkoutFocusSpan | null>(() => hovered.value ?? locked.value);
export const lockedFocusKey = computed<string | null>(() => locked.value?.key ?? null);
export const hoveredFocusKey = readonly(computed<string | null>(() => hovered.value?.key ?? null));

export const setHoverFocusSpan = (span: WorkoutFocusSpan | null): void => {
  if (span && (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end <= span.start)) {
    hovered.value = null;
    return;
  }
  if (hovered.value?.key === span?.key && hovered.value?.start === span?.start && hovered.value?.end === span?.end) return;
  hovered.value = span;
};

export const toggleLockedFocusSpan = (span: WorkoutFocusSpan): void => {
  if (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end <= span.start) return;
  locked.value = locked.value?.key === span.key ? null : span;
};

export const clearWorkoutFocusSpan = (): void => {
  hovered.value = null;
  locked.value = null;
};

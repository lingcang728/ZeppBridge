/**
 * 任务名自动生成：用户不必先想名字。标题框为空时显示它当占位，保存和
 * 导出文件夹也用它。规则：`<方向或运动> · <日期>`。
 */
import type { AiTask } from '../bridge/types';
import type { Workout } from '../../types';
import { defineMessages, messagesOf } from '../../i18n';
import { formatDate } from '../format';
import { workoutDisplayLabel } from '../workouts';
import { AI_TASK_CATEGORY_META } from './categories';
import { pickedDayCount } from './pickedDays';

const messages = defineMessages(
  { recentDays: (days: number) => `最近 ${days} 天`, pickedDays: (days: number) => `挑了 ${days} 天`, andMore: (count: number) => ` 等 ${count} 次` },
  { recentDays: (days: number) => `Last ${days} days`, pickedDays: (days: number) => `${days} picked ${days === 1 ? 'day' : 'days'}`, andMore: (count: number) => ` +${count - 1} more` },
  { recentDays: (days: number) => `Últimos ${days} días`, pickedDays: (days: number) => `${days} ${days === 1 ? 'día elegido' : 'días elegidos'}`, andMore: (count: number) => ` y ${count - 1} más` },
  'lib/aiTask/title',
);

/** 没选运动时「最近 N 天」的 N：启用的窗口类别里回溯最长的那个。 */
export const recentWindowDays = (task: Pick<AiTask, 'categories'>): number =>
  task.categories
    .filter((range) => range.enabled && AI_TASK_CATEGORY_META[range.category].hasWindow)
    .reduce((max, range) => Math.max(max, range.days_before + (range.include_workout_day ? 1 : 0)), 0) || 14;

/** 「最近 14 天」或「挑了 3 天」：任务名和往返详情说的是同一句。 */
export const taskRangeText = (categories: AiTask['categories']): string => {
  const picked = pickedDayCount(categories);
  return picked ? messagesOf(messages).pickedDays(picked) : messagesOf(messages).recentDays(recentWindowDays({ categories }));
};

export const autoTaskTitle = (
  task: Pick<AiTask, 'categories'>,
  selectedWorkouts: Workout[],
  templateLabel: string | null,
  now: Date = new Date(),
): string => {
  const t = messagesOf(messages);
  const [first] = [...selectedWorkouts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  // 收集箱开的任务只交挑的那几天：叫「挑了 N 天」，不叫「最近 N 天」。
  const subject = first
    ? `${workoutDisplayLabel(first)}${selectedWorkouts.length > 1 ? t.andMore(selectedWorkouts.length) : ''}`
    : taskRangeText(task.categories);
  const head = templateLabel ?? subject;
  const date = formatDate(first ? first.start_time : now.toISOString());
  return `${head} · ${date}`;
};

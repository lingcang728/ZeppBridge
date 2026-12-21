/**
 * 运动详情页「带着本场上下文去问 AI」的共享动作（供页头 AskAiButton 与心率卡警醒胶囊共用）。
 */
import { useRouter } from 'vue-router';
import { AI_TASK_CATEGORY_META } from '../lib/aiTask/categories';
import { daysEndingOn, type AskPreset } from '../lib/metricAsk';
import type { AiTaskCategory } from '../lib/bridge/types';
import { useAiTaskDraft } from './useAiTaskDraft';
import { armPageMorph } from './usePageMorph';
import { dayKey } from '../lib/aiTask/bridgeScale';

export const useLaunchAsk = () => {
  const router = useRouter();
  const ctl = useAiTaskDraft();

  const launchAsk = async (opts: {
    preset: AskPreset;
    prompt: string;
    workoutId?: string | null;
    workoutIds?: string[];
    nightDate?: string | null;
    sourceEl?: HTMLElement | null;
    anySize?: boolean;
  }) => {
    const { preset, prompt, workoutId, workoutIds, nightDate, sourceEl, anySize } = opts;
    const daysOf = (category: AiTaskCategory) => preset.daysBy?.[category] ?? preset.days;
    ctl.resetDraft();
    for (const range of ctl.draft.value.categories) {
      if (!AI_TASK_CATEGORY_META[range.category].hasWindow) continue;
      ctl.setCategoryEnabled(range.category, preset.categories.includes(range.category));
    }
    ctl.setWindowDays(preset.days - 1);
    for (const category of preset.categories) {
      if (daysOf(category) !== preset.days) ctl.setCategoryDays(category, daysOf(category) - 1);
    }
    if (preset.detail) ctl.setDetailLevel(preset.detail);
    if (workoutId) ctl.setWorkoutSelected(workoutId, true);
    if (workoutIds?.length) {
      for (const id of workoutIds) ctl.setWorkoutSelected(id, true);
    }
    const today = dayKey();
    if (nightDate && nightDate < today) {
      ctl.applyPicks(
        new Map(preset.categories.map((category) => [category, daysEndingOn(nightDate, daysOf(category))])),
        today,
      );
    }
    ctl.setPrompt(prompt);
    armPageMorph(sourceEl ?? null, '/ai', { anySize });
    await router.push('/ai');
  };

  return { launchAsk };
};

/**
 * 舞台左边那一把牌（2026-10-08 横向舞台）：一类一张，收集箱挑的日子并进那一类的牌面；再加一张个人档案。
 * 「加一类」不再是一张虚线牌（它横在线网中间，第二轮），是撒牌区底下的一枚胶囊。合计不超过 8 张。
 *
 * 牌面只说三件事：这一类叫什么、交多长一段（最近 N 天 / 挑了 N 天）、里面几天真有数据（`have/total`，
 * 来自 `ai_task_preview` 的 coverage，和寄出前检查同源）。还没算出来时数字写「—」，不写 0。
 * 关着的类别不在预览里（预览只算要交的）：「加一类」里的牌改从「你的过去」那条 90 天条带现数（只数不导出），
 * 条带还没读回来时牌面画骨架闪光（`pending`），不画「—」。
 */
import { computed } from 'vue';
import type { IconName } from '../../components/Icon.vue';
import { AI_TASK_CATEGORY_META, categoryLabel, categoryRangeOf, foodExclusionOf } from '../../lib/aiTask/categories';
import { emptyCategories } from '../../lib/aiTask/emptyCategories';
import type { AiTask, AiTaskCategory, AiTaskCoverage, AiTaskPreview } from '../../lib/bridge/types';
import { useAiTaskDraft } from '../useAiTaskDraft';
import { useAiTaskPreview } from '../useAiTaskPreview';
import { useBridgeStrip } from '../useBridgeStrip';
import { useStageText } from '../../components/ai/stage/stage.i18n';
import { useBridgeText } from '../../components/ai/bridge/bridge.i18n';
import { defineMessages, useMessages } from '../../i18n';
import { formatDate, formatDistance } from '../../lib/format';
import { workoutDisplayLabel } from '../../lib/workouts';
import { pageQuery } from '../../lib/pageQueries';
import { peek } from '../../lib/readCache';
import { useAiDerived } from './useAiHub';
import type { Workout } from '../../types';
import type { DayStripRow } from '../../types/timeBridge';

/** 从运动页「问 AI」进来、只交这一次运动时，运动牌叫「本次运动」（10-28：以前写「期间运动记录 · 最近 1 天」，看不出带的是哪次）。 */
const anchorMessages = defineMessages(
  { thisWorkout: '本次运动' },
  { thisWorkout: 'This workout' },
  { thisWorkout: 'Este entrenamiento' },
  'composables/ai/useStageCards',
);

export const STAGE_DATA_ORDER: readonly AiTaskCategory[] = ['sleep', 'recovery', 'resting_hr', 'heart_rate', 'workout', 'training', 'body'];

export interface StageCardModel {
  id: string;
  kind: 'data' | 'profile';
  category: AiTaskCategory | null;
  icon: IconName;
  tint: string;
  title: string;
  line: string;
  /** 大字：有数据的天数；没算出来是 null（画「—」）。 */
  have: number | null;
  total: number | null;
  sub: string | null;
  /** 数字还在读（画骨架闪光）。 */
  pending?: boolean;
}

/**
 * 从 90 天条带数一类在某段范围里几天有记录（同一类的几行指标合在一起，一天有一行有就算）。
 * 范围是「最近 days 天」或挑的那几天；超出条带的日子不算进分母。没有这一类的行时返回 null。
 */
export const stripCoverage = (rows: DayStripRow[], category: AiTaskCategory, days: number, picked: readonly string[] = []) => {
  const mine = rows.filter((row) => row.category === category);
  if (!mine.length) return null;
  const dates = [...new Set(mine.flatMap((row) => row.cells.map((cell) => cell.date)))].sort();
  const wanted = picked.length ? dates.filter((date) => picked.includes(date)) : dates.slice(-Math.max(1, days));
  const filled = new Set(mine.flatMap((row) => row.cells.filter((cell) => cell.has || cell.value !== null).map((cell) => cell.date)));
  return { days_with_data: wanted.filter((date) => filled.has(date)).length, days_in_range: wanted.length };
};

/** 一类的覆盖：不按运动分的那一行优先（同底栏小牌的取法）。 */
const coverageOf = (rows: AiTaskCoverage[], category: AiTaskCategory) => {
  const mine = rows.filter((row) => row.category === category);
  return mine.find((row) => row.workout_id === null) ?? mine[0] ?? null;
};

/** 决定这一类覆盖数的东西：这一类的范围（开关、天数、挑的日子）和关联的运动。 */
const rangeKey = (task: AiTask, category: AiTaskCategory) => {
  const range = categoryRangeOf(task.categories, category);
  return JSON.stringify([range.enabled, range.days_before, range.include_workout_day, [...(range.picked_days ?? [])].sort(), [...task.workout_ids].sort()]);
};

/**
 * 预览里这一类的覆盖，只有当它是按「现在这一类的范围」算出来的才作数；草稿改过、新结果还没回来（或算失败）时
 * 返回 null，牌面画「—」，不拿上一份任务的数字冒充（10-09：挑了 1 天的训练负荷写着 7/7）。
 */
export const freshCoverage = (preview: AiTaskPreview | null, computedFor: AiTask | null, draft: AiTask, category: AiTaskCategory) => {
  if (!preview || !computedFor || rangeKey(computedFor, category) !== rangeKey(draft, category)) return null;
  return coverageOf(preview.coverage, category);
};

export const useStageCards = () => {
  const { draft } = useAiTaskDraft();
  const { preview, previewTask } = useAiTaskPreview();
  const strips = useBridgeStrip();
  const s = useStageText();
  const b = useBridgeText();
  const empty = computed(() => emptyCategories(strips.rows.value));
  const anchor = useMessages(anchorMessages);
  const { picked: pickedWorkouts } = useAiDerived();

  /** 只交一次运动（运动类只看那一天、没挑日子）：那一次运动本身；最近列表里没有就看运动页留下的缓存。 */
  const soloWorkout = (): Workout | null => {
    const range = categoryRangeOf(draft.value.categories, 'workout');
    const [id, ...rest] = draft.value.workout_ids;
    if (!id || rest.length || range.days_before !== 0 || range.picked_days?.length) return null;
    return pickedWorkouts.value.find((w) => w.workout_id === id) ?? peek(pageQuery.workoutDetail(id))?.value ?? null;
  };

  const dataCard = (category: AiTaskCategory): StageCardModel => {
    const meta = AI_TASK_CATEGORY_META[category];
    const range = categoryRangeOf(draft.value.categories, category);
    const picked = range.picked_days?.length ?? 0;
    const row = range.enabled
      ? freshCoverage(preview.value, previewTask.value, draft.value, category)
      : stripCoverage(strips.rows.value, category, range.days_before + 1, range.picked_days ?? []);
    const pending = !row && !range.enabled && strips.loading.value;
    const solo = category === 'workout' ? soloWorkout() : null;
    if (solo) {
      return {
        id: category, kind: 'data', category, icon: meta.icon, tint: meta.tint, title: anchor.value.thisWorkout,
        line: formatDate(solo.start_time),
        have: row ? row.days_with_data : null,
        total: row ? row.days_in_range : null,
        sub: [workoutDisplayLabel(solo), formatDistance(solo.distance_meters, '')].filter(Boolean).join(' '),
      };
    }
    const extra = category === 'workout' ? draft.value.workout_ids.length : 0;
    return {
      id: category, kind: 'data', category, icon: meta.icon, tint: meta.tint, title: categoryLabel(category),
      line: picked ? s.value.picked(picked) : s.value.recent(range.days_before + 1),
      have: row ? row.days_with_data : null,
      total: row ? row.days_in_range : null,
      sub: extra ? s.value.extraWorkouts(extra) : row && !row.days_with_data ? s.value.noRecord : foodExclusionOf(range).length ? s.value.foodOff : null,
      pending,
    };
  };

  const enabled = (category: AiTaskCategory) => categoryRangeOf(draft.value.categories, category).enabled;
  /** 关着的数据类别：「加一类」里列出来（90 天都没记录的也列，写明没有记录）。 */
  const off = computed(() => STAGE_DATA_ORDER.filter((category) => !enabled(category)));

  const cards = computed<StageCardModel[]>(() => {
    const out = STAGE_DATA_ORDER.filter(enabled).map(dataCard);
    const note = draft.value.personal_note.trim();
    out.push({
      id: 'personal_note', kind: 'profile', category: 'personal_note', icon: 'user', tint: 'var(--muted)', title: b.value.profile,
      line: note ? s.value.profileFilled : s.value.profileEmpty, have: null, total: null, sub: note ? note.slice(0, 28) : null,
    });
    return out;
  });

  return { cards, off, empty, dataCard };
};

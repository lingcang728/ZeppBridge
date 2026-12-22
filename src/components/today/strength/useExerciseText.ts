/* 动作、肌群、一组写成什么字：面板里各处同一份。 */
import { computed, ref } from 'vue';
import { isChineseLocale, locale, useMessages } from '../../../i18n';
import { formatNumber } from '../../../lib/format';
import { exerciseLabel } from '../../../lib/strength/label';
import { resolveStrengthMuscleLabel, strengthCatalogMessages } from '../../../lib/strengthCatalog.i18n';
import { useStrengthCatalog } from '../../../composables/useStrengthCatalog';
import type { DraftSet, WeightUnit } from '../../../lib/strength/logDraft';
import type { StrengthExercise } from '../../../types/strengthLog';
import { useStrengthLogText } from './strengthLog.i18n';

export const useExerciseText = () => {
  const t = useStrengthLogText();
  const names = useMessages(strengthCatalogMessages);
  const zepp = useStrengthCatalog(ref(true));
  const nameOf = (one: StrengthExercise): string => exerciseLabel(
    { actionCode: one.action_code, exerciseKey: one.exercise_key, exerciseName: one.exercise_name, alias: one.alias },
    names.value, one.action_code >= 0 ? zepp.value.get(one.action_code)?.name : null,
  );
  const muscleOf = (group: string | null | undefined): string => resolveStrengthMuscleLabel(group, names.value) ?? '';
  const weightText = (weight: number, unit: WeightUnit) => `${formatNumber(weight, { maximumFractionDigits: 2 })} ${unit}`;
  /** `22 kg × 10`、`45 秒`、`自重 × 12`。 */
  const setText = (set: DraftSet, unit: WeightUnit, exercise: StrengthExercise): string => {
    const amount = set.seconds !== null ? t.value.secs(set.seconds) : formatNumber(set.reps);
    if (set.weight !== null) return `${weightText(set.weight, unit)} × ${amount}`;
    if (set.seconds !== null) return amount;
    return exercise.equipment === 'bodyweight' || exercise.self_weight ? `${t.value.bodyweight} × ${amount}` : `× ${amount}`;
  };
  const chinese = computed(() => isChineseLocale(locale.value));
  return { t, nameOf, muscleOf, setText, chinese };
};

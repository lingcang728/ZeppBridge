/** 一个动作在界面上叫什么：自己起的名字 > 本机字典 > Zepp 目录给的名字 > `#编号`。 */
import { resolveStrengthExerciseLabel, type StrengthCatalogShape } from '../strengthCatalog.i18n';

export interface NamedExercise {
  actionCode: number;
  exerciseKey: string | null;
  exerciseName: string | null;
  alias: string | null;
}

export const exerciseLabel = (exercise: NamedExercise, catalog: StrengthCatalogShape, zeppName?: string | null): string =>
  exercise.alias ?? resolveStrengthExerciseLabel(exercise.exerciseKey, exercise.actionCode, catalog, zeppName, exercise.exerciseName);

/**
 * 概览「我关注」的三个区块（纯函数，不碰 Vue、不出文案）：睡眠、日常状态、训练。
 * 选了哪个，概览就把那一类的卡摆到最上面；卡一张不少。
 */

export type FocusArea = 'sleep' | 'daily' | 'training';

/** 区块顺序（设置里那行和首次提问的芯片都按这个顺序）。 */
export const FOCUS_AREAS: readonly FocusArea[] = ['sleep', 'daily', 'training'];

const isArea = (value: unknown): value is FocusArea =>
  (FOCUS_AREAS as readonly string[]).includes(value as FocusArea);

/** 只留认识的区块、去重、保持点选顺序。 */
export const normalizeAreas = (value: unknown): FocusArea[] => {
  if (!Array.isArray(value)) return [];
  const out: FocusArea[] = [];
  for (const item of value) if (isArea(item) && !out.includes(item)) out.push(item);
  return out;
};

/**
 * 滑块上的一格：「均衡」= 没有偏好（页面原样），其余三格各对应一个区块。
 * 滑块一次只停在一格上；旧版多选存下的两个区块读成「均衡」，用户一拖就换成单选。
 */
export type FocusChoice = 'all' | FocusArea;
export const FOCUS_CHOICES: readonly FocusChoice[] = ['all', ...FOCUS_AREAS];

export const focusChoiceOf = (areas: readonly string[]): FocusChoice => {
  const picked = normalizeAreas(areas);
  return picked.length === 1 ? picked[0]! : 'all';
};

export const areasForChoice = (choice: FocusChoice): FocusArea[] => (choice === 'all' ? [] : [choice]);

/** 区块在界面语言里的名字（菜单 / 芯片 / 那行提问共用一份）。 */
export const FOCUS_AREA_KEYS: Record<FocusArea, string> = {
  sleep: 'areaSleep',
  daily: 'areaDaily',
  training: 'areaTraining',
};

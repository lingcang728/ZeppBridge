/**
 * 改动先画出来用的：和 edit.ts 同样的几种改法，落在校验过的那一条训练上，不经书写格式。
 * 只管画面；写进草稿的仍是 edit.ts，对不对由后端重新校验。
 */
import type { PlanSport, PlanStep, PlanStepNode, PlanWorkout } from '../../types/trainingPlan';
import type { AddKind } from './edit';
import { SPORT_VARIANTS } from './reshape';

const swap = <T>(list: T[], index: number, value: T): T[] => list.map((item, i) => (i === index ? value : item));
const step = (intensity: PlanStep['intensity'], minutes: number): PlanStep => ({ intensity, length: { type: 'time', seconds: minutes * 60 }, target: { type: 'open' } });
const NEW: Record<AddKind, () => PlanStepNode> = {
  warmup: () => ({ type: 'step', ...step('warmup', 10) }),
  step: () => ({ type: 'step', ...step('active', 10) }),
  cooldown: () => ({ type: 'step', ...step('cooldown', 10) }),
  repeat: () => ({ type: 'repeat', times: 4, steps: [step('active', 3), step('recovery', 2)] }),
};

export const local = {
  /** 换大类：原来的子类型还能用就留着，不能用就换成新大类的第一个，胶囊上不会一个都没选中。 */
  sport: (workout: PlanWorkout, sport: PlanSport): PlanWorkout => ({
    ...workout, sport, variant: workout.variant && SPORT_VARIANTS[sport].includes(workout.variant) ? workout.variant : SPORT_VARIANTS[sport][0],
  }),
  step: (workout: PlanWorkout, [at, inner]: number[], change: Partial<Pick<PlanStep, 'length' | 'target'>>): PlanWorkout => {
    const node = workout.steps[at!];
    if (!node) return workout;
    if (node.type === 'step') return { ...workout, steps: swap(workout.steps, at!, { ...node, ...change }) };
    const old = node.steps[inner ?? -1];
    return old ? { ...workout, steps: swap(workout.steps, at!, { ...node, steps: swap(node.steps, inner!, { ...old, ...change }) }) } : workout;
  },
  repeat: (workout: PlanWorkout, at: number, times: number): PlanWorkout => {
    const node = workout.steps[at];
    return node?.type === 'repeat' ? { ...workout, steps: swap(workout.steps, at, { ...node, times: Math.min(50, Math.max(1, Math.round(times))) }) } : workout;
  },
  remove: (workout: PlanWorkout, [at, inner]: number[]): PlanWorkout => {
    const node = workout.steps[at!];
    if (node?.type === 'repeat' && inner !== undefined && node.steps.length > 1) {
      return { ...workout, steps: swap(workout.steps, at!, { ...node, steps: node.steps.filter((_, i) => i !== inner) }) };
    }
    return { ...workout, steps: workout.steps.filter((_, i) => i !== at) };
  },
  /** 位置和 edit.ts 的 addStep 一致：热身最前，放松最后，其余放在结尾的放松之前。 */
  add: (workout: PlanWorkout, kind: AddKind): { workout: PlanWorkout; index: number } => {
    const steps = [...workout.steps];
    let index = kind === 'warmup' ? 0 : steps.length;
    if (kind === 'step' || kind === 'repeat') {
      for (let last = steps[index - 1]; last?.type === 'step' && last.intensity === 'cooldown'; last = steps[index - 1]) index -= 1;
    }
    steps.splice(index, 0, NEW[kind]());
    return { workout: { ...workout, steps }, index };
  },
};

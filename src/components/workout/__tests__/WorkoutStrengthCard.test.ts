import { describe, expect, it, vi } from 'vitest';
import { createSSRApp, h, shallowRef } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { StrengthCatalogAction, StrengthWorkoutDetail } from '../../../types';

// 当前语言的 Zepp 动作目录（#163）：1107 是 1001 起的新动作，静态表里没有。
vi.mock('../../../composables/useStrengthCatalog', () => ({
  useStrengthCatalog: () =>
    shallowRef(
      new Map<number, StrengthCatalogAction>([
        [1107, { action_code: 1107, name: '辅助背屈伸', primary_groups: ['back'], secondary_groups: [], main_positions: [34, 35, 36, 37], sub_positions: [] }],
        [62, { action_code: 62, name: 'Push-up', primary_groups: ['chest'], secondary_groups: [], main_positions: [], sub_positions: [], self_weight: true }],
        [14, { action_code: 14, name: 'Lateral Raises', primary_groups: ['shoulders'], secondary_groups: ['back'], main_positions: [3, 4, 38, 39], sub_positions: [34, 35] }],
      ]),
    ),
}));

import WorkoutStrengthCard from '../WorkoutStrengthCard.vue';
import { mergeExercises } from '../../../composables/useStrengthDetail';

const set = (over: Partial<StrengthWorkoutDetail['sets'][number]>) => ({
  set_index: 1,
  action_code: 0,
  exercise_key: null,
  muscle_group: null,
  reps: 12,
  weight_value: null,
  weight_unit: 'kg' as const,
  weight_kg: null,
  duration_ms: null,
  avg_hr: null,
  calories_kcal: null,
  ...over,
});

const strength: StrengthWorkoutDetail = {
  total_sets: 4,
  total_reps: 46,
  total_volume_kg: 349.98,
  rest_seconds: 36,
  sets: [
    set({ set_index: 1, action_code: 65, exercise_key: 'biceps_curl', muscle_group: 'biceps', weight_value: 21, weight_kg: 21, duration_ms: 22467, avg_hr: 88, calories_kcal: 3 }),
    set({ set_index: 2, action_code: 14, exercise_key: 'lateral_raises', muscle_group: 'shoulders', weight_value: 18, weight_unit: 'lb', weight_kg: 8.165, duration_ms: 23371, avg_hr: 89, calories_kcal: 3 }),
    set({ set_index: 3, action_code: 1107, duration_ms: 61234, exercise_name: 'Assisted Back Extension' }),
    set({ set_index: 4, action_code: 4242, reps: 10 }),
  ],
  exercise_groups: [],
};

const textOf = async (detail: StrengthWorkoutDetail) =>
  (await renderToString(createSSRApp({ render: () => h(WorkoutStrengthCard, { strength: detail }) })))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
const text = () => textOf(strength);
/** 只有一个动作时逐组直接摊开，SSR 里看得到每一组。 */
const oneExercise = (sets: StrengthWorkoutDetail['sets']): StrengthWorkoutDetail =>
  ({ ...strength, sets: sets.map((item, i) => ({ ...item, set_index: i + 1 })) });

describe('workout strength card', () => {
  it('shows set times like the Zepp app: hundredths, truncated, with a running total', async () => {
    const out = await textOf(oneExercise([
      set({ action_code: 65, exercise_key: 'biceps_curl', weight_value: 21, weight_kg: 21, duration_ms: 22467, calories_kcal: 3 }),
      set({ action_code: 65, exercise_key: 'biceps_curl', weight_value: 21, weight_kg: 21, duration_ms: 23371, calories_kcal: 3 }),
      set({ action_code: 65, exercise_key: 'biceps_curl', reps: 10 }),
    ]));
    // 22467 ms → 22.46（截断不进位），23371 → 23.37，累计 45.83。
    expect(out).toContain('22.46 秒 22.46 秒');
    expect(out).toContain('23.37 秒 45.83 秒');
    expect(out).toContain('3 千卡');
    // 第 3 组没有用时：不拿 0 顶，累计也就此打住；没记重量写「未记录」，不写成徒手。
    expect(out).toMatch(/#3 未记录 × 10 — — — —/);
  });

  it('names new action codes from the Zepp catalog and only falls back to #code when nobody knows', async () => {
    const out = await text();
    expect(out).toContain('二头弯举');
    expect(out).toContain('辅助背屈伸');
    expect(out).not.toContain('#1107');
    expect(out).toContain('#4242');
    // 新动作的主肌群来自目录；侧平举的辅助肌群（斜方肌 → 背部）单列一行。
    expect(out).toContain('背部 1 组 辅助肌群 背部 1 组');
  });

  it('drops .00 on whole seconds, names unknown codes plainly and keeps the volume in the unit the sets use', async () => {
    const lbOnly: StrengthWorkoutDetail = {
      ...strength,
      total_volume_kg: 81.65,
      sets: [
        set({ set_index: 1, action_code: 2999, weight_value: 18, weight_unit: 'lb', weight_kg: 8.165, reps: 10, duration_ms: 60000 }),
        set({ set_index: 2, action_code: 2999, reps: 8, duration_ms: 38000 }),
      ],
    };
    const out = await textOf(lbOnly);
    expect(out).toContain('1分00秒 1分00秒');
    expect(out).toContain('38 秒 1分38秒');
    expect(out).not.toContain('.00');
    expect(out).toContain('未识别动作 #2999');
    // 各组都记 lb：总训练量也用 lb（81.65 kg = 180 lb），不随设置换成 kg。
    expect(out).toContain('180 lb');
  });

  it('merges sets of the same exercise into one row: sets, total reps, weight range', async () => {
    const bench = { action_code: 6, exercise_key: 'bench_press', muscle_group: 'chest' };
    const row = { action_code: 5, exercise_key: 'bent_over_row', muscle_group: 'back' };
    const detail = oneExercise([
      set({ ...bench, reps: 10, weight_value: 80, weight_kg: 80 }),
      set({ ...row, reps: 8, weight_value: 60, weight_kg: 60 }),
      // 隔了别的动作再练一轮：还是同一行。
      set({ ...bench, reps: 7, weight_value: 92.5, weight_kg: 92.5 }),
      set({ ...row, reps: 8, weight_value: 60, weight_kg: 60 }),
    ]);
    const out = await textOf(detail);
    expect(out).toMatch(/卧推 胸部 2 17 80–92\.5 kg/);
    expect(out).toMatch(/背部 2 16 60 kg/);
    expect(out.match(/卧推/g)).toHaveLength(1);
    // 多个动作时收着，逐组不在画面上。
    expect(out).not.toContain('#1');
    expect(mergeExercises(detail.sets).map((item) => item.sets.map((one) => one.set_index))).toEqual([[1, 3], [2, 4]]);
  });

  it('keeps kg and lb apart instead of converting or mixing them in one range', () => {
    const [row] = mergeExercises([
      set({ set_index: 1, action_code: 40, weight_value: 8, weight_kg: 8 }),
      set({ set_index: 2, action_code: 40, weight_value: 22, weight_unit: 'lb', weight_kg: 9.979 }),
    ]);
    expect(row.weights).toEqual([{ unit: 'kg', min: 8, max: 8 }, { unit: 'lb', min: 22, max: 22 }]);
    expect(row.hasUnweighted).toBe(false);
  });

  it('shows a missing weight as not recorded — never as zero, never as bodyweight unless the exercise is', async () => {
    const out = await textOf(oneExercise([
      // 有两组记了、一组没记（含 0 和 null）：范围只看记了的，另写一个「未记录」。
      set({ action_code: 6, exercise_key: 'bench_press', reps: 7, weight_value: 60, weight_kg: 60 }),
      set({ action_code: 6, exercise_key: 'bench_press', reps: 7, weight_value: 0, weight_kg: 0 }),
      set({ action_code: 6, exercise_key: 'bench_press', reps: 7, weight_value: 62.5, weight_kg: 62.5 }),
      // 整个动作都没记。
      set({ action_code: 5, exercise_key: 'bent_over_row', reps: 9 }),
      // 自重动作：徒手；目录里没有的老动作（97 平板支撑）也认得。
      set({ action_code: 62, exercise_key: 'push_up', reps: 15 }),
      set({ action_code: 97, exercise_key: 'plank', reps: 1 }),
    ]));
    expect(out).toMatch(/3 21 60–62\.5 kg 未记录/);
    expect(out).toMatch(/1 9 未记录/);
    expect(out).toMatch(/1 15 徒手/);
    expect(out).toMatch(/1 1 徒手/);
    expect(out).not.toMatch(/ 0 kg/);
    expect(out).not.toMatch(/ 0–/);
  });

  it('marks a weighted set of a bodyweight exercise with its weight', async () => {
    const out = await textOf(oneExercise([
      set({ action_code: 62, exercise_key: 'push_up', reps: 12 }),
      set({ action_code: 62, exercise_key: 'push_up', reps: 8, weight_value: 10, weight_kg: 10 }),
    ]));
    expect(out).toMatch(/2 20 10 kg 徒手/);
    expect(out).toContain('#1 徒手 × 12');
    expect(out).toContain('#2 10 kg × 8');
  });

  it('shows an imported bodyweight set as bodyweight and a timed-only set by its time', async () => {
    // 训记的引体向上带「自重」标记（负编号，目录里查不到）；平板支撑只记了 60 秒。
    const pullUps = await textOf(oneExercise([
      set({ action_code: -12345, exercise_name: '引体向上', reps: 10, bodyweight: true }),
    ]));
    expect(pullUps).toContain('#1 徒手 × 10');
    expect(pullUps).not.toContain('未记录');
    const plank = await textOf(oneExercise([
      set({ action_code: -54321, exercise_name: '平板支撑', reps: 0, duration_ms: 60_000 }),
    ]));
    expect(plank).not.toContain('未记录');
    expect(plank).not.toContain('× 0');
    const [row] = mergeExercises([set({ action_code: -54321, reps: 0, duration_ms: 60_000 })]);
    expect([row.hasUnweighted, row.timedMs]).toEqual([false, 60_000]);
  });
});

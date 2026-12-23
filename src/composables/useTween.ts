/**
 * 跟着一组数慢慢走：目标变了就从此刻的位置接着走，先快后慢、不过冲。
 * 换饮品、改量、拖完吸附都用它：画面读走到一半的数，写库的仍是目标值。
 */
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { lessMotion } from '../lib/motion/lessMotion';
import { paced } from '../lib/motion/timing';

/** 从 `from` 走到 `to`；返回的函数让它就地停住。 */
export const tween = (from: readonly number[], to: readonly number[], ms: number, write: (value: number[]) => void): (() => void) => {
  if (lessMotion() || document.hidden) { write([...to]); return () => undefined; }
  let raf = 0;
  let start = 0;
  const tick = (now: number) => {
    start ||= now;
    const k = Math.min(1, (now - start) / ms);
    const eased = 1 - (1 - k) ** 4;
    write(to.map((value, i) => from[i]! + (value - from[i]!) * eased));
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
};

/** 多出来的那几项从 0 长起来；原来一项都没有（数据刚到）就直接到位。 */
export const useTween = (goal: () => number[], ms = paced(460)): Readonly<Ref<readonly number[]>> => {
  const shown = shallowRef<readonly number[]>(goal());
  let stop = () => {};
  watch(goal, (next) => {
    const now = shown.value;
    if (next.length === now.length && next.every((value, i) => value === now[i])) return;
    stop();
    if (!now.length || !next.length) { shown.value = next; return; }
    stop = tween(next.map((_, i) => now[i] ?? 0), next, ms, (value) => { shown.value = value; });
  });
  onScopeDispose(() => stop());
  return shown;
};

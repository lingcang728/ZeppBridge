import { lessMotion } from './lessMotion';

/** 展开 / 收起一块：高度从 0 长到自己的高度、同时淡入；收起反过来。FoldTransition 和列表里的一行共用。 */
export interface FoldOptions {
  duration?: number;
  origin?: string;
  scale?: number;
  /** 自己带上下内边距 / 边框的块：一起收到 0，不然最后剩内边距那么高、啪地一下没了。 */
  padded?: boolean;
  /** 收起和同时展开的另一块走同一条曲线、同样久：一条从这边挪到那边时，下面的内容只朝一个方向走，不先沉再收。 */
  even?: boolean;
}

const flat = (options: FoldOptions): Keyframe => ({
  height: '0px', minHeight: '0px', opacity: 0, transform: `translateY(-6px) scale(${options.scale ?? 1})`, marginTop: '0px', marginBottom: '0px',
  ...(options.padded ? { paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' } : {}),
});

const EASE_IN = 'cubic-bezier(.4, .6, .2, 1)';

export const foldIn = (el: Element, done: () => void, options: FoldOptions = {}): void => {
  const node = el as HTMLElement;
  if (lessMotion()) { done(); return; }
  const height = options.padded ? node.offsetHeight : node.scrollHeight;
  node.style.overflow = 'clip';
  node.style.transformOrigin = options.origin ?? '50% 0';
  const animation = node.animate(
    [flat(options), { height: `${height}px`, opacity: 1, transform: 'none' }],
    { duration: options.duration ?? 320, easing: EASE_IN },
  );
  const finish = () => { node.style.overflow = ''; node.style.transformOrigin = ''; done(); };
  animation.finished.then(finish, finish);
};

export const foldOut = (el: Element, done: () => void, options: FoldOptions = {}): void => {
  const node = el as HTMLElement;
  if (lessMotion()) { done(); return; }
  const height = node.offsetHeight;
  node.style.overflow = 'clip';
  node.style.transformOrigin = options.origin ?? '50% 0';
  const animation = node.animate(
    [{ height: `${height}px`, opacity: 1, transform: 'none' }, flat(options)],
    options.even
      ? { duration: options.duration ?? 320, easing: EASE_IN, fill: 'forwards' }
      : { duration: Math.round((options.duration ?? 320) * 0.8), easing: 'cubic-bezier(.4, 0, .7, .2)', fill: 'forwards' },
  );
  animation.finished.then(done, done);
};

/** 一块的内容换成另一种样子（一行字 ↔ 输入框）：高度从旧的平滑走到新的。 */
export const foldResize = async (find: () => HTMLElement | null | undefined, change: () => Promise<unknown>): Promise<void> => {
  const before = find()?.offsetHeight;
  await change();
  const node = find();
  if (!node || before === undefined || before === node.offsetHeight || lessMotion()) return;
  node.style.overflow = 'clip';
  const animation = node.animate([{ height: `${before}px` }, { height: `${node.offsetHeight}px` }], { duration: 260, easing: 'cubic-bezier(.4, .6, .2, 1)' });
  await animation.finished.catch(() => undefined);
  node.style.overflow = '';
};

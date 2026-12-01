import type { Ledger } from './ledger';
import type { MorphState } from './types';
import type { Trail } from './links';

/** 展开 / 收回两段共用的东西：状态、账本，以及「退回来处」（Esc 打断展开时用）。 */
export interface MorphCtx {
  state: MorphState;
  ledger: Ledger;
  back: () => void;
  /** 替用户点一下页面里的这样东西（收回途中点在暗层上，真正想点的是它底下那个）。 */
  press: (el: Element) => void;
  /** 收回途中又点了正在缩的那一页：从来处重新展开 `path`（从此刻接着长，expand.ts 的 reversing）。 */
  reopen: (trail: Trail, path: string) => void;
}

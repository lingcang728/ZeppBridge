declare global {
  interface Window {
    /** Native Linux startup disables snapshot transitions for fallback rendering paths. */
    __ZB_DISABLE_VIEW_TRANSITIONS__?: boolean;
  }
}

/** An exposed API can still crash a WebKitGTK fallback renderer. */
export const canUseViewTransitions = (): boolean =>
  typeof document.startViewTransition === 'function' && !window.__ZB_DISABLE_VIEW_TRANSITIONS__;

/**
 * 换场放着的时候，点击全落在 <html> 上：整页都被快照代替了，`pointer-events: none` 也还不回去（Chromium 实测），
 * 用户点了什么都没反应。这里记下最后一下点在哪（同时叫 `onClick`，调用方可以让动画快点收尾），
 * 换场结束后调返回的函数，把这一下补给那个位置上的东西。
 */
export const catchClicks = (onClick: () => void): (() => void) => {
  let at: { x: number; y: number } | null = null;
  const take = (event: MouseEvent) => {
    if (event.target !== document.documentElement) return;
    at = { x: event.clientX, y: event.clientY };
    onClick();
  };
  document.addEventListener('click', take, true);
  return () => {
    document.removeEventListener('click', take, true);
    if (!at) return;
    document.elementFromPoint(at.x, at.y)
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
  };
};

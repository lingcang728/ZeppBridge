/**
 * 输入法组字（中文拼音、日文假名、韩文字母、越南语声调……）期间的按键和文字都还没定：
 * 这时不能把回车 / Esc 当快捷键，也不能改写输入框里的字——改一下 value 组字就断了，候选词丢失、留下半截字母。
 *
 * - Chromium（Windows WebView2）：组字中的 keydown 报 key = 'Process'、keyCode = 229；
 *   确认候选词那一下的 keyup 却报 'Enter'，所以快捷键一律挂在 keydown 上，不挂 keyup。
 * - WebKit（macOS）：组字中的 keydown 照报 'Enter' / 'Escape'，但 isComposing 为真。
 */
export const imeBusy = (event: Event): boolean =>
  Boolean((event as KeyboardEvent).isComposing) || (event as KeyboardEvent).keyCode === 229;

/**
 * 回车 / Esc 这类快捷键的统一入口：组字中什么都不做（键交给输入法），否则拦下默认行为再执行。
 * 模板里写 `@keydown.enter="keyDone($event, () => commit($event))"`，替代 `@keydown.enter.prevent="commit"`。
 */
export const keyDone = (event: KeyboardEvent, action: () => void, options: { stop?: boolean } = {}): void => {
  if (imeBusy(event)) return;
  event.preventDefault();
  if (options.stop) event.stopPropagation();
  action();
};

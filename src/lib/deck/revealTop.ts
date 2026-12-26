/** 顶栏浮在内容上面，占这么高。 */
const TOP_BAR = 92;

/** 换了内容以后，它的开头要看得见：上沿滚到顶栏后面去了，就把滚动区停到刚好露出来的地方；本来看得见就不动。 */
export const revealTop = (el: Element | null | undefined): void => {
  const scroller = document.getElementById('main-content');
  if (!el || !scroller) return;
  const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  if (top < TOP_BAR) scroller.scrollTop += top - TOP_BAR;
};

/**
 * 大块画面动着的时候，顶栏和胶囊的玻璃外沿先只留模糊、摘掉折射（shell.css 的 html[data-gliding]）。
 *
 * 那几圈折射是 SVG 滤镜（位移图 + 色散）：画面里只要有一块在动，合成器每帧都要把它们整条重算。4K 屏上实测，
 * 设置卡打开、弹窗长出来、切时间范围都被压在每秒 100 帧上下，120Hz 的屏就一路掉帧；只摘折射、模糊照旧，能到 1000 帧以上。
 * 滚动（data-scrolling）和进出整页（data-motion）各有自己的标记，这里管其余的：谁要动一大块，起步时报一下要动多久。
 *
 * 属性只被几个类名的规则用到，切它不会让整页样式重算；停稳再等一小会儿才挂回去，连着的几段不来回切。
 */
const LINGER_MS = 160;
let until = 0;
let timer = 0;

export const quietGlass = (ms: number): void => {
  if (typeof document === 'undefined') return;
  const end = performance.now() + ms + LINGER_MS;
  if (end <= until) return;
  until = end;
  const root = document.documentElement;
  if (!root.hasAttribute('data-gliding')) root.setAttribute('data-gliding', '');
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { until = 0; root.removeAttribute('data-gliding'); }, ms + LINGER_MS);
};

/**
 * 浏览器预览的窄窗：桌面版窗口窄了会用 webview 的原生缩放整体缩一点，浏览器里没有这个接口，
 * 根元素的 CSS zoom 又会让坐标对不上。所以把预览装进一层框，框按倍率缩放、里面的视口按倍率变大——
 * 里面看到的宽度、媒体查询、坐标和桌面版一样。
 */
export const mountZoomFrame = (): void => {
  const frame = document.createElement('iframe');
  // 路由一导入就会把地址里的参数收走，这里要的是打开时的那个地址。
  frame.src = performance.getEntriesByType('navigation')[0]?.name ?? window.location.href;
  frame.title = document.title;
  frame.allow = 'clipboard-write';
  window.sessionStorage.removeItem('zb.zoom-applied');
  let factor = 1;
  const fit = () => {
    Object.assign(frame.style, { width: `${window.innerWidth / factor}px`, height: `${window.innerHeight / factor}px`, transform: factor === 1 ? '' : `scale(${factor})` });
  };
  Object.assign(frame.style, { position: 'fixed', inset: '0 auto auto 0', border: '0', transformOrigin: '0 0' });
  Object.assign(window, { __zbZoom: (next: number) => { factor = next || 1; fit(); } });
  window.addEventListener('resize', fit);
  document.body.style.cssText = 'margin:0;overflow:hidden;background:#0D0F12';
  document.body.replaceChildren(frame);
  fit();
};

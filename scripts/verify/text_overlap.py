"""文字重叠矩阵：每种界面语言 × 主要页面，断言看得见的文字两两不压在一起。

起因（2026-10-07 用户截图）：法语里指标卡的标题「Stress」和「Above usual by 14 pts」叠在一起、
「Ask AI」被挤成两行。顶栏有 topbar_collision.py 守着，页面里的卡片头、胶囊、按钮以前没人守。

做法：演示模式（?demo=1，不需要真实库）打开页面，等动画放完，用 Range 量每一段可见文字的每一行的矩形；
两段不同元素的文字矩形相交超过较小那块的 25% 就算重叠（祖孙关系、同一个元素的多行不算）。
浮层、提示气泡这类本来就盖在上面的（role=tooltip、[data-ash-skip]、不可见的）和压在牌堆下面的（[data-stacked]）跳过；
身体年龄的立体卷筒（.drum，十个数字叠在同一处）和运动详情侧栏里斜放的缩略卡也跳过。

需要先起不带夹具的开发服务器（.claude/launch.json 的 landing-dev，端口 5190）：
    python scripts/verify/text_overlap.py [--url http://127.0.0.1:5190] [--locales fr,de] [--width 1440] [--theme light] [--paths /,/body]
退出码 0 = 全部通过。全量十六种语言约二十分钟，改动时用 --locales / --paths 只查相关的，单线程、不会满载。
"""
import argparse
import asyncio
import sys
from datetime import date, timedelta

from playwright.async_api import TimeoutError as PlaywrightTimeout, async_playwright

# 全部十六种界面语言。
LOCALES = ['zh', 'zh-TW', 'en', 'es', 'nl', 'pt-BR', 'pt-PT', 'de', 'ru', 'hi-IN', 'fr', 'it', 'pl', 'ko', 'ca', 'ja']
# 计划模块（2026-10-12 第 3 批）：周视图和明天的单天页（演示库的计划从今天排起）。
PATHS = ['/', '/body', '/training', '/heart', '/activity', '/ai', '/ai/exchanges', '/ai/check', '/ai/plan',
         f'/ai/plan/{(date.today() + timedelta(days=1)).isoformat()}', '/settings',
         # 记录列表：日档、运动年档（整页履历）。
         '/sleep', '/workouts', '/workouts?zoom=year',
         # 身体年龄、年度回顾，和今日日记弹层的每个面板。
         '/body-age', '/recap', '/?record=home', '/?record=caffeine', '/?record=water', '/?record=food', '/?record=strength',
         '/?record=bedtime', '/?record=links', '/?record=cycle']
# 点开以后才出现的整屏层（第三轮 A8：牌桌展开后头部、范围胶囊、提示条不能和牌压在一起）。
OVERLAYS = {'/body': ('.pick-days', '牌桌'), '/ai': ('.face-switch .segment-item >> nth=1', '计划面'),
            # 首页「今日一问」展开、睡眠列表左下托盘点开。
            '/': ('.ask-main', '今日一问'), '/sleep': ('.tray-handle', '托盘')}
# 从列表点进第一晚的详情页（时长卡中间那块），再点开睡前日志浮层。
DRILLS = {'/sleep': ('a[href*="sleep/"]', '/sleep/详情', '.np-journal', '日志浮层')}

PROBE = """() => {
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const visible = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false;
      if (n.matches('[role=tooltip], [data-ash-skip], [data-stacked], .sr-only, .visually-hidden, .drum, .stage-window.mode-strip, .stage-window.mode-hidden, .stage-window.mode-behind')) return false;
      // 收起的 <details>：里面的内容不画，但 Range 仍量得到矩形。
      if (n.parentElement?.matches('details:not([open])') && n.tagName !== 'SUMMARY') return false;
    }
    return true;
  };
  /* 看得见的部分：文字矩形和每一层 overflow 不是 visible 的祖先求交（省略号截掉的、滚轮两边被遮掉的不算）。
     层：最近的 fixed / sticky 祖先（浮层、底栏、顶栏）。只比同一层里的文字——浮层盖住页面是设计，不是重叠。 */
  const clipAndLayer = (el) => {
    let box = { l: -1e9, t: -1e9, r: 1e9, b: 1e9 };
    let layer = document.body;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.clipPath !== 'none' || s.maskImage !== 'none' || /paint|strict|content/.test(s.contain)) {
        const r = n.getBoundingClientRect();
        box = { l: Math.max(box.l, r.left), t: Math.max(box.t, r.top), r: Math.min(box.r, r.right), b: Math.min(box.b, r.bottom) };
      }
      if (layer === document.body && (s.position === 'fixed' || s.position === 'sticky')) layer = n;
    }
    return { box, layer };
  };
  /* 斜放的牌：量到的是外接矩形，比字本身高一截，上下两行会假相交。按累计倾角还原成字自己的高和宽（中心不变）。 */
  const tiltOf = (el) => {
    let deg = 0;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.rotate !== 'none') deg += parseFloat(s.rotate.split(' ').pop()) || 0;
      if (s.transform !== 'none') { const m = new DOMMatrixReadOnly(s.transform); deg += Math.atan2(m.b, m.a) * 180 / Math.PI; }
    }
    return Math.abs(deg) * Math.PI / 180;
  };
  const upright = (raw, tilt) => {
    if (tilt < 0.005 || tilt > 0.5) return raw;
    const W = raw.width, H = raw.height, c = Math.cos(tilt), s = Math.sin(tilt), k = Math.cos(2 * tilt);
    const w = Math.max(1, (W * c - H * s) / k), h = Math.max(1, (H * c - W * s) / k);
    const x = (raw.left + raw.right) / 2, y = (raw.top + raw.bottom) / 2;
    return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
  };
  let node;
  while ((node = walker.nextNode())) {
    if (!node.textContent || !node.textContent.trim()) continue;
    const el = node.parentElement;
    if (!el || !visible(el)) continue;
    const { box, layer } = clipAndLayer(el);
    const range = document.createRange();
    range.selectNodeContents(node);
    const tilt = tiltOf(el);
    for (const rect of range.getClientRects()) {
      const raw = upright(rect, tilt);
      const r = { left: Math.max(raw.left, box.l), right: Math.min(raw.right, box.r), top: Math.max(raw.top, box.t), bottom: Math.min(raw.bottom, box.b) };
      if (r.right - r.left < 3 || r.bottom - r.top < 6) continue;
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      boxes.push({ el, layer, l: r.left, r: r.right, t: r.top, b: r.bottom, text: node.textContent.trim().slice(0, 30) });
    }
  }
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.layer !== b.layer) continue;
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (w <= 0 || h <= 0) continue;
      const small = Math.min((a.r - a.l) * (a.b - a.t), (b.r - b.l) * (b.b - b.t));
      if (w * h > small * 0.25) out.push(`「${a.text}」×「${b.text}」`);
    }
  }
  return [...new Set(out)].slice(0, 12);
}"""


# 首页提醒卡叠：一张张翻到最上面各查一遍，最后停在「今日一问」（压在下面时点不到）。
async def flip_stack(page, loc):
    failures = 0
    stack = page.locator('.card-stack:has(.ask-main)').first
    grip = stack.locator('.stack-grip')
    if not await grip.count():
        return 0
    for n in range(await stack.locator('.stack-layer').count()):
        if await stack.locator('.stack-layer:not([data-stacked]) .ask-main').count():
            break
        await grip.click()
        await page.wait_for_timeout(1500)
        found = await page.evaluate(PROBE)
        if found:
            failures += 1
        print(f"{'✗' if found else '✓'} {loc:6} /+提醒卡{n + 2} " + '；'.join(found))
    return failures


# 顶栏之外的正文已经有字。
READY = "() => (document.querySelector('main')?.innerText.trim().length ?? 0) > 60"


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='http://127.0.0.1:5190')
    ap.add_argument('--locales', default=','.join(LOCALES))
    ap.add_argument('--width', type=int, default=1440)
    ap.add_argument('--theme', choices=('dark', 'light'), default='dark')
    ap.add_argument('--paths', help='只查这几页，逗号分隔；不给就全查')
    args = ap.parse_args()
    paths = args.paths.split(',') if args.paths else PATHS
    failures = 0
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel='chrome', headless=True)
        for loc in args.locales.split(','):
            page = await browser.new_page(viewport={'width': args.width, 'height': 900})
            for path in paths:
                await page.goto(f'{args.url}/?demo=1&theme={args.theme}&lang={loc}&route={path}')
                # 机器忙的时候页面要好几秒才出来：空白页量不出重叠，不能算通过。
                try:
                    await page.wait_for_function(READY, timeout=30000)
                except PlaywrightTimeout:
                    failures += 1
                    print(f'✗ {loc:6} {path:12} 30 秒没加载出来')
                    continue
                # 日记弹层是懒加载的：没打开就只查到了首页，不能算通过。
                if 'record=' in path:
                    try:
                        await page.wait_for_selector('.dialog-panel h2', timeout=30000)
                    except PlaywrightTimeout:
                        failures += 1
                        print(f'✗ {loc:6} {path:12} 弹层没打开')
                        continue
                await page.wait_for_timeout(2600)
                found = await page.evaluate(PROBE)
                if found:
                    failures += 1
                    print(f'✗ {loc:6} {path:12} ' + '；'.join(found))
                else:
                    print(f'✓ {loc:6} {path}')
                if path == '/':
                    failures += await flip_stack(page, loc)
                if path in OVERLAYS:
                    selector, label = OVERLAYS[path]
                    trigger = page.locator(selector).first
                    if not await trigger.count():
                        failures += 1
                        print(f'✗ {loc:6} {path}+{label} 找不到入口 {selector}')
                    else:
                        await trigger.click()
                        await page.wait_for_timeout(2200)
                        found = await page.evaluate(PROBE)
                        name = f'{path}+{label}'
                        if found:
                            failures += 1
                            print(f'✗ {loc:6} {name:12} ' + '；'.join(found))
                        else:
                            print(f'✓ {loc:6} {name}')
                        await page.keyboard.press('Escape')
                        await page.wait_for_timeout(1500)
                if path in DRILLS:
                    link, name, pop, pop_label = DRILLS[path]
                    target = page.locator(link).first
                    if not await target.count():
                        failures += 1
                        print(f'✗ {loc:6} {name:12} 找不到入口 {link}')
                        continue
                    await target.click()
                    await page.wait_for_timeout(2600)
                    for label, trigger in ((name, None), (f'{name}+{pop_label}', pop)):
                        if trigger:
                            button = page.locator(trigger).first
                            if not await button.count():
                                continue
                            await button.click()
                            await page.wait_for_timeout(1500)
                        found = await page.evaluate(PROBE)
                        if found:
                            failures += 1
                            print(f'✗ {loc:6} {label:12} ' + '；'.join(found))
                        else:
                            print(f'✓ {loc:6} {label}')
                    await page.keyboard.press('Escape')
                    await page.wait_for_timeout(800)
            await page.close()
        await browser.close()
    print(f'\n{failures} 处页面有文字重叠' if failures else '\n全部通过：没有文字压在一起')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))

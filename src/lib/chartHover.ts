/**
 * 所有图表共用的悬停层。
 *
 * ECharts 自带的那一套不用：指针每动一格它都要重画整张画布（指示线、放大的点、事件区带的高亮都画在画布上），
 * 提示框挂在图边上来回隐现、还会压在指针底下，十几张图的页面上就是一片闪。
 * 这里画布只画数据，永远不收指针事件；指示线、点、读数框是盖在上面的几个 DOM，只动 transform / opacity。
 *
 * 规则对每张图都一样：按横向距离吸到最近的一个读数（散点图按直线距离），不用点中；指针还在图里就一直有读数，
 * 移出才淡掉；读数框贴着图的顶边走、站在指示线旁边，不挡指针；← → 换点，Enter 等于点一下。
 *
 * 接了 `pick` 的图用来挑日子：点一下是最近的那个读数，按住横着拖是一段；`marks` 里的日子在图上留一个点。
 *
 * 图表照旧在 `option.tooltip.formatter` 里写读数的内容；`option.hover.clickable` 说哪些点能点（不写就是全部能点，
 * 前提是组件接了 `@click`）。
 */
import type { EChartsType } from 'echarts/core';
import './chartHover.css';

type Raw = Record<string, unknown>;

export interface HoverParam {
  axisValue: string | number;
  axisValueLabel: string;
  name: string;
  dataIndex: number;
  seriesIndex: number;
  seriesName: string;
  value: unknown;
  data: unknown;
  color?: string;
  marker: string;
  componentType: 'series';
}
/** 图上要点亮的一段（分段节奏条、事件胶囊指着的那段时间）；类目轴写类目名，时间轴写时刻。 */
export interface FocusBand { from: string | number; to: string | number; color: string }
export interface ChartHoverConfig {
  /** 这一处点下去有没有反应：没有就不给手型。`near` = 指针就在那个点上。 */
  clickable?: (param: HoverParam, near: boolean) => boolean;
}
/** 挑中的一天或一段（类目轴的类目名），和它在屏幕上的位置：横向正中、最高的那个读数。 */
export interface HoverPick { from: string; to: string; x: number; y: number }
export interface ChartHoverHandlers {
  pick: ((pick: HoverPick) => void) | null;
  axis: (value: number | null) => void;
  click: ((param: HoverParam) => void) | null;
}

interface Series { index: number; raw: Raw; data: unknown[]; bar: boolean; hidden: boolean }
interface Slot { x: number; dataIndex: number; series?: Series }
interface Model {
  near: boolean;
  category: string[] | null;
  series: Series[];
  slots: Slot[];
  tip: ((params: unknown) => string) | null;
  config: ChartHoverConfig;
}

const NEAR_PX = 14;
/** 按下以后横着挪过这么多才算拖。 */
const SWEEP_PX = 6;
const MARK_PX = 7;
const GAP = 14;
const EDGE = 2;

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const first = (value: unknown): Raw => (Array.isArray(value) ? value[0] : value) as Raw ?? {};
const valueOf = (item: unknown): unknown => (isObject(item) ? item.value : item);
const yOf = (item: unknown): number | null => {
  const value = valueOf(item);
  const y = Array.isArray(value) ? value[1] : value;
  return typeof y === 'number' && Number.isFinite(y) ? y : null;
};
const xOf = (item: unknown): number => {
  const value = valueOf(item);
  return Array.isArray(value) ? Number(value[0]) : Number.NaN;
};

/** 给 ECharts 的那一份：提示框关掉（我们自己画），私有字段拿走。按对象记着，同一份 option 不重复生成。 */
const cleaned = new WeakMap<object, Raw>();
export const withoutHover = (option: Raw): Raw => {
  let out = cleaned.get(option);
  if (!out) {
    const { hover: _hover, ...rest } = option;
    out = { ...rest, tooltip: { show: false } };
    cleaned.set(option, out);
  }
  return out;
};

const buildModel = (option: Raw): Model | null => {
  const tooltip = first(option.tooltip);
  const xAxis = first(option.xAxis);
  if (typeof tooltip.formatter !== 'function' || !option.xAxis) return null;
  const near = tooltip.trigger === 'item';
  const category = xAxis.type === 'category' ? (xAxis.data as string[]) ?? [] : null;
  const list = (Array.isArray(option.series) ? option.series : [option.series]) as Raw[];
  const series = list.map((raw, index): Series => {
    const line = (raw.lineStyle ?? {}) as Raw;
    const item = (raw.itemStyle ?? {}) as Raw;
    return { index, raw, data: (raw.data as unknown[]) ?? [], bar: raw.type === 'bar', hidden: line.opacity === 0 || item.color === 'transparent' };
  });
  let slots: Slot[] = [];
  if (near) {
    for (const s of series) if (s.raw.type === 'scatter') s.data.forEach((item, dataIndex) => { if (yOf(item) !== null) slots.push({ x: xOf(item), dataIndex, series: s }); });
    slots.sort((a, b) => a.x - b.x);
  } else if (category) {
    slots = category.map((_, index) => ({ x: index, dataIndex: index }));
  } else {
    const seen = new Set<number>();
    for (const s of series) for (let i = 0; i < s.data.length; i += 1) {
      const x = xOf(s.data[i]);
      if (yOf(s.data[i]) !== null && !seen.has(x)) { seen.add(x); slots.push({ x, dataIndex: i }); }
    }
    slots.sort((a, b) => a.x - b.x);
  }
  return { near, category, series, slots, tip: tooltip.formatter as Model['tip'], config: (option.hover ?? {}) as ChartHoverConfig };
};

/** 有序数组里离 `x` 最近的一个。 */
export const nearestIndex = (slots: readonly { x: number }[], x: number): number => {
  let lo = 0;
  let hi = slots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (slots[mid]!.x < x) lo = mid + 1; else hi = mid;
  }
  return lo > 0 && x - slots[lo - 1]!.x <= slots[lo]!.x - x ? lo - 1 : lo;
};

const groups = new Map<string, Set<ChartHover>>();
const node = (className: string, parent: HTMLElement) => {
  const el = document.createElement('div');
  el.className = className;
  parent.appendChild(el);
  return el;
};

export class ChartHover {
  private layer: HTMLElement;
  private hit: HTMLElement;
  private line: HTMLElement;
  private column: HTMLElement;
  private tip: HTMLElement;
  private dots: HTMLElement[] = [];
  private bands: HTMLElement[] = [];
  private focus: FocusBand[] = [];
  private sweep: HTMLElement;
  private sweepFrom = -1;
  /** 刚拖完一段：紧跟着的那一下 click 不算点。 */
  private swept = false;
  private marked: string[] = [];
  private marks = new Map<string, HTMLElement>();
  private model: Model | null = null;
  private stale = true;
  private current = -1;
  private params: HoverParam[] = [];
  /** 读数框站在指示线的哪一边、是不是让到了底下。能不换就不换，免得来回跳。 */
  private side: 'left' | 'right' = 'right';
  private low = false;
  private pointer: { x: number; y: number } | null = null;
  private pressed: { x: number; y: number } | null = null;
  private group = '';
  /** 画布重画完：图区可能挪了位置；指针还在图里，就原地换成新数据里最近的那个读数。 */
  private onRendered = () => {
    const fresh = this.stale;
    this.layout();
    if (!(this.moved() || fresh) || this.current < 0) return;
    const pointer = this.pointer;
    if (pointer) { this.current = -1; this.follow(pointer); } else this.hide();
  };

  constructor(
    private host: HTMLElement,
    private chart: EChartsType,
    private option: () => Raw,
    private handlers: () => ChartHoverHandlers,
    label: string,
  ) {
    host.style.position = 'relative';
    this.layer = node('chart-hover', host);
    this.sweep = node('chart-hover-sweep', this.layer);
    this.column = node('chart-hover-column', this.layer);
    this.line = node('chart-hover-line', this.layer);
    this.hit = node('chart-hover-hit', this.layer);
    this.tip = node('chart-hover-tip', this.layer);
    this.tip.setAttribute('aria-hidden', 'true');
    this.hit.tabIndex = 0;
    this.hit.setAttribute('role', 'slider');
    this.hit.setAttribute('aria-label', label);
    this.hit.addEventListener('pointerenter', this.move);
    this.hit.addEventListener('pointermove', this.move);
    this.hit.addEventListener('pointerdown', this.down);
    this.hit.addEventListener('pointerup', this.up);
    this.hit.addEventListener('pointerleave', this.leave);
    this.hit.addEventListener('pointercancel', this.leave);
    this.hit.addEventListener('click', this.press);
    this.hit.addEventListener('keydown', this.key);
    this.hit.addEventListener('blur', this.leave);
    chart.on('finished', this.onRendered);
    this.layout();
  }

  dispose() {
    this.join('');
    if (!this.chart.isDisposed()) this.chart.off('finished', this.onRendered);
    this.layer.remove();
  }

  join(group: string) {
    if (group === this.group) return;
    groups.get(this.group)?.delete(this);
    this.group = group;
    if (!group) return;
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group)!.add(this);
  }

  /** 换了一份 option（画布这时已经画好新的了）。 */
  refresh() {
    this.stale = true;
    // 换了数据，曲线会滑到新位置：旧的点淡掉，等线停下新的再出来。
    const again = this.marks.size > 0;
    this.dropMarks(() => true);
    this.layer.classList.toggle('marks-late', again);
    this.onRendered();
  }

  setFocus(bands: FocusBand[]) {
    this.focus = bands;
    this.paintFocus();
  }

  setMarks(names: string[]) {
    // 换范围时外面会给一份内容一样的新数组：不重画，免得抢在曲线停下之前冒出来。
    if (names.length === this.marked.length && names.every((name, i) => name === this.marked[i])) return;
    this.marked = names;
    this.layer.classList.remove('marks-late');
    this.paintMarks();
  }

  hide() {
    if (this.current < 0) return;
    this.current = -1;
    this.layer.classList.remove('live');
    for (const el of [this.line, this.column, this.tip, ...this.dots]) el.classList.remove('on');
    this.hit.classList.remove('can-pick');
  }

  /* ── 坐标 ── */

  private drawnAt = '';
  private moved(): boolean {
    const rect = this.plot();
    const key = rect ? `${rect.x},${rect.y},${rect.width},${rect.height}` : '';
    const changed = key !== this.drawnAt;
    this.drawnAt = key;
    return changed;
  }

  private getModel(): Model | null {
    if (this.stale) { this.model = buildModel(this.option()); this.stale = false; }
    return this.model;
  }

  private xPx(x: number): number { return this.chart.convertToPixel({ xAxisIndex: 0 }, x) as number; }

  private yPx(series: Series, x: number, y: number): number {
    return (this.chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: Number(series.raw.yAxisIndex ?? 0) }, [x, y]) as number[])[1]!;
  }

  private plot(): { x: number; y: number; width: number; height: number } | null {
    const internals = this.chart as unknown as { getModel?: () => { getComponent?: (name: string) => { coordinateSystem?: { getRect?: () => { x: number; y: number; width: number; height: number } } } | undefined } | undefined };
    return internals.getModel?.()?.getComponent?.('grid')?.coordinateSystem?.getRect?.() ?? null;
  }

  /** 感应区从图区顶边铺到画布底边（连同横轴的字）；顶上的图例留给 ECharts。 */
  private layout() {
    if (this.chart.isDisposed()) return;
    const rect = this.plot();
    this.hit.hidden = !rect || !this.getModel()?.slots.length;
    if (!rect) return;
    this.hit.style.top = `${Math.max(0, rect.y - 8)}px`;
    this.line.style.height = `${rect.height}px`;
    this.column.style.height = `${rect.height}px`;
    this.paintFocus();
    this.paintMarks();
  }

  private dropMarks(gone: (name: string) => boolean) {
    for (const [name, el] of this.marks) {
      if (!gone(name)) continue;
      this.marks.delete(name);
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 200);
    }
  }

  private paintMarks() {
    const model = this.marked.length || this.marks.size ? this.getModel() : null;
    const category = model?.category;
    if (!model || !category || !this.plot()) return;
    const wanted = new Set(this.marked);
    this.dropMarks((name) => !wanted.has(name));
    const step = category.length > 1 ? Math.abs(this.xPx(1) - this.xPx(0)) : MARK_PX;
    this.layer.style.setProperty('--mark', `${Math.max(4, Math.min(MARK_PX, step)).toFixed(1)}px`);
    category.forEach((name, index) => {
      if (!wanted.has(name)) return;
      const at = this.pointAt(model, index);
      if (!at) return;
      let el = this.marks.get(name);
      if (!el) this.marks.set(name, el = this.layer.insertBefore(Object.assign(document.createElement('div'), { className: 'chart-hover-mark' }), this.column));
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
    });
  }

  /** 第 `index` 个类目上看得见的那个读数在图上的位置。 */
  private pointAt(model: Model, index: number): { x: number; y: number } | null {
    const slot = model.slots[index];
    const param = slot && this.visible(this.paramsAt(model, slot));
    const y = param ? yOf(param.data) : null;
    return slot && param && y !== null ? { x: this.xPx(slot.x), y: this.yPx(model.series[param.seriesIndex]!, slot.x, y) } : null;
  }

  private visible(params: HoverParam[]): HoverParam | null {
    return [...params].reverse().find((item) => !this.model!.series[item.seriesIndex]!.hidden && yOf(item.data) !== null) ?? null;
  }

  private paintFocus() {
    const rect = this.focus.length ? this.plot() : null;
    const model = this.focus.length ? this.getModel() : null;
    this.focus.forEach((band, i) => {
      const el = this.bands[i] ??= this.layer.insertBefore(Object.assign(document.createElement('div'), { className: 'chart-hover-focus' }), this.layer.firstChild);
      const at = (value: string | number) => (model?.category ? model.category.indexOf(String(value)) : Number(value));
      const [from, to] = [at(band.from), at(band.to)];
      if (!rect || !model || !(from >= 0) || !(to >= from)) { el.classList.remove('on'); return; }
      const left = Math.max(rect.x, this.xPx(from));
      const right = Math.min(rect.x + rect.width, this.xPx(to));
      // 刚亮起来的先摆到位再淡入；已经亮着的滑到下一段。
      const entering = !el.classList.contains('on');
      if (entering) el.style.transition = 'none';
      el.style.setProperty('--band', band.color);
      el.style.width = `${Math.max(3, right - left)}px`;
      el.style.height = `${rect.height}px`;
      el.style.transform = `translate(${left}px,${rect.y}px)`;
      if (entering) { void el.offsetWidth; el.style.transition = ''; }
      el.classList.toggle('on', right >= left);
    });
    for (let i = this.focus.length; i < this.bands.length; i += 1) this.bands[i]!.classList.remove('on');
  }

  /* ── 读数 ── */

  private paramsAt(model: Model, slot: Slot): HoverParam[] {
    const legend = (this.chart as unknown as { getModel?: () => { getComponent?: (name: string) => { isSelected?: (name: string) => boolean } | undefined } }).getModel?.()?.getComponent?.('legend');
    const out: HoverParam[] = [];
    for (const s of slot.series ? [slot.series] : model.series) {
      const name = String(s.raw.name ?? '');
      if (name && legend?.isSelected?.(name) === false) continue;
      let index = slot.dataIndex;
      if (!model.category && !slot.series) {
        if (xOf(s.data[index]) !== slot.x) index = s.data.findIndex((item) => xOf(item) === slot.x);
        if (index < 0 || yOf(s.data[index]) === null) continue;
      }
      const data = s.data[index];
      const label = model.category ? model.category[index] ?? '' : slot.x;
      const own = isObject(data) ? (data.itemStyle as Raw | undefined)?.color : undefined;
      const styled = own ?? this.chart.getVisual({ seriesIndex: s.index, dataIndex: index }, 'color');
      const color = typeof styled === 'string' ? styled : ((s.raw.itemStyle as Raw | undefined)?.color ?? (s.raw.lineStyle as Raw | undefined)?.color) as string | undefined;
      out.push({
        axisValue: label, axisValueLabel: String(label), name: String(label), dataIndex: index, seriesIndex: s.index, seriesName: name,
        value: valueOf(data), data, color,
        marker: `<span style="display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:50%;background:${color ?? 'currentColor'}"></span>`,
        componentType: 'series',
      });
    }
    return out;
  }

  private html(model: Model, params: HoverParam[]): string {
    return params.length ? model.tip?.(model.near ? params[0] : params) || '' : '';
  }

  /** 从 `index` 起往两边找有读数的格子：没测的那天不停在一个空框上。 */
  private settle(model: Model, index: number, step: 1 | -1 | 0): { index: number; params: HoverParam[]; html: string } | null {
    for (let away = 0; away < model.slots.length; away += 1) {
      for (const at of step ? [index + away * step] : away ? [index - away, index + away] : [index]) {
        const slot = model.slots[at];
        if (!slot) continue;
        const params = this.paramsAt(model, slot);
        const html = this.html(model, params);
        if (html) return { index: at, params, html };
      }
    }
    return null;
  }

  private show(index: number, step: 1 | -1 | 0 = 0): boolean {
    const model = this.getModel();
    const rect = this.plot();
    if (!model?.slots.length || !rect) return false;
    const found = this.settle(model, index, step);
    if (!found) return false;
    if (found.index === this.current) { this.placeTip(); return true; }
    const entering = this.current < 0;
    this.current = found.index;
    this.params = found.params;
    const slot = model.slots[found.index]!;
    const x = this.xPx(slot.x);
    if (entering) { this.layer.classList.add('jump'); this.tip.style.minWidth = ''; this.low = false; }
    this.tip.innerHTML = found.html;
    this.hit.setAttribute('aria-valuemin', '0');
    this.hit.setAttribute('aria-valuemax', String(model.slots.length - 1));
    this.hit.setAttribute('aria-valuenow', String(found.index));
    this.hit.setAttribute('aria-valuetext', (this.tip.textContent ?? '').trim());

    const bars = !model.near && model.series.some((s) => s.bar);
    this.line.classList.toggle('on', !bars && !model.near);
    this.line.style.transform = `translate(${x}px, ${rect.y}px)`;
    this.column.classList.toggle('on', bars);
    if (bars) {
      const slotWidth = model.slots.length > 1 ? Math.abs(this.xPx(model.slots[1]!.x) - this.xPx(model.slots[0]!.x)) : rect.width;
      const width = Math.min(slotWidth, 30);
      this.column.style.width = `${width}px`;
      this.column.style.transform = `translate(${x - width / 2}px, ${rect.y}px)`;
    }
    let used = 0;
    for (const param of found.params) {
      const series = model.series[param.seriesIndex]!;
      const y = yOf(param.data);
      if (series.bar || series.hidden || series.raw.stack || y === null) continue;
      const dot = this.dots[used] ??= node('chart-hover-dot', this.layer);
      dot.classList.toggle('big', model.near);
      dot.classList.add('on');
      dot.style.setProperty('--dot', param.color ?? 'var(--ink)');
      dot.style.transform = `translate(${x}px, ${this.yPx(series, slot.x, y)}px)`;
      dot.dataset.series = String(param.seriesIndex);
      used += 1;
    }
    for (let i = used; i < this.dots.length; i += 1) this.dots[i]!.classList.remove('on');
    this.tip.classList.add('on');
    this.placeTip();
    this.layer.classList.add('live');
    if (entering) { void this.layer.offsetWidth; this.layer.classList.remove('jump'); }
    return true;
  }

  /** 读数框站在指示线旁边、贴着图的顶边。左右都站不下（小卡片）时夹在图里，压到指针就让到另一头。 */
  private placeTip() {
    const model = this.model;
    const rect = this.plot();
    const slot = model?.slots[this.current];
    if (!model || !rect || !slot) return;
    const x = this.xPx(slot.x);
    const width = this.tip.offsetWidth;
    const height = this.tip.offsetHeight;
    const total = this.host.clientWidth;
    const fits = { right: x + GAP + width <= total - EDGE, left: x - GAP - width >= EDGE };
    if (!fits[this.side]) this.side = fits.right ? 'right' : fits.left ? 'left' : x > total / 2 ? 'left' : 'right';
    const left = Math.max(EDGE, Math.min(total - EDGE - width, this.side === 'right' ? x + GAP : x - GAP - width));
    // 高过一行的读数往图外上方借一点，少盖住曲线。
    const short = rect.height < 130;
    const top = short ? Math.max(0, rect.y - height + 6) : rect.y - 8 - Math.min(34, Math.max(0, height - 48));
    const bottom = Math.max(top, this.host.clientHeight - height);
    const covers = (y: number) => {
      const p = this.pointer;
      return Boolean(p && p.x > left - 10 && p.x < left + width + 10 && p.y > y - 8 && p.y < y + height + 8);
    };
    if (covers(this.low ? bottom : top) && !covers(this.low ? top : bottom)) this.low = !this.low;
    else if (this.low && fits[this.side]) this.low = false;
    const y = this.low ? bottom : top;
    this.tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(y)}px)`;
  }

  private follow(point: { x: number; y: number }) {
    const model = this.getModel();
    if (!model?.slots.length) return;
    let index: number;
    if (model.near) {
      let best = Infinity;
      index = 0;
      model.slots.forEach((slot, i) => {
        const dx = this.xPx(slot.x) - point.x;
        const dy = this.yPx(slot.series!, slot.x, yOf(slot.series!.data[slot.dataIndex])!) - point.y;
        const distance = dx * dx + dy * dy;
        if (distance < best) { best = distance; index = i; }
      });
    } else {
      // 数值轴、时间轴、类目轴（按下标）都是线性的：两个点就能把像素换回横轴上的值。
      const from = model.slots[0]!.x;
      const to = model.slots[model.slots.length - 1]!.x;
      const a = this.xPx(from);
      const b = this.xPx(to);
      index = b === a ? 0 : nearestIndex(model.slots, from + ((point.x - a) / (b - a)) * (to - from));
    }
    this.change(() => this.show(index));
  }

  /** 换点以后告诉外面、带动同组的图。 */
  private change(run: () => boolean) {
    const before = this.current;
    if (!run() || !this.model) { this.hide(); return; }
    this.hit.classList.toggle('can-pick', Boolean(this.picked()));
    if (this.current === before) return;
    const x = this.model.slots[this.current]!.x;
    this.handlers().axis(x);
    for (const other of groups.get(this.group) ?? []) if (other !== this) other.showAt(x);
  }

  private showAt(x: number) {
    const model = this.getModel();
    if (!model?.slots.length || this.chart.isDisposed() || !this.host.clientWidth) return;
    this.show(nearestIndex(model.slots, x));
  }

  /** 此刻点下去会点中的那一项；点了没反应就是 null。 */
  private picked(): HoverParam | null {
    const { click, pick } = this.handlers();
    if (!this.model || this.current < 0 || !(click || pick)) return null;
    const param = [...this.params].reverse().find((item) => !this.model!.series[item.seriesIndex]!.hidden) ?? null;
    if (!param || pick) return param;
    const { clickable } = this.model.config;
    if (!clickable) return param;
    const slot = this.model.slots[this.current]!;
    const y = yOf(param.data);
    const near = !this.pointer || (y !== null && Math.hypot(this.xPx(slot.x) - this.pointer.x, this.yPx(this.model.series[param.seriesIndex]!, slot.x, y) - this.pointer.y) <= NEAR_PX);
    return clickable(param, near) ? param : null;
  }

  /** 点中的那一处 / 拖过的那一段交出去。 */
  private commit(from = this.current) {
    const { pick, click } = this.handlers();
    const model = this.model;
    if (!pick) {
      const param = this.picked();
      if (param) click?.(param);
      return;
    }
    if (!model?.category || this.current < 0) return;
    const [a, b] = [Math.min(from, this.current), Math.max(from, this.current)];
    let y = Infinity;
    for (let index = a; index <= b; index += 1) y = Math.min(y, this.pointAt(model, index)?.y ?? Infinity);
    if (!Number.isFinite(y)) return;
    const box = this.host.getBoundingClientRect();
    const scale = this.host.clientWidth ? box.width / this.host.clientWidth : 1;
    pick({ from: model.category[a]!, to: model.category[b]!, x: box.left + ((this.xPx(a) + this.xPx(b)) / 2) * scale, y: box.top + y * scale });
  }

  private paintSweep() {
    const rect = this.plot();
    const model = this.model;
    if (!rect || !model || this.current < 0) return;
    const a = this.xPx(model.slots[this.sweepFrom]!.x);
    const b = this.xPx(model.slots[this.current]!.x);
    const pad = Math.min(14, rect.width / model.slots.length / 2);
    const color = this.visible(this.params)?.color;
    if (color) this.sweep.style.setProperty('--dot', color);
    Object.assign(this.sweep.style, { left: `${Math.min(a, b) - pad}px`, width: `${Math.abs(a - b) + pad * 2}px`, top: `${rect.y}px`, height: `${rect.height}px` });
    this.sweep.classList.add('on');
  }

  private endSweep() {
    this.sweepFrom = -1;
    this.sweep.classList.remove('on');
  }

  /* ── 指针与键盘 ── */

  private local(event: PointerEvent | MouseEvent) {
    // 舞台会把卡整张缩放：按实际显示的大小换算回图自己的坐标。
    const box = this.host.getBoundingClientRect();
    const scale = box.width ? this.host.clientWidth / box.width : 1;
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
  }

  private move = (event: PointerEvent) => {
    this.pointer = this.local(event);
    // 从按下的那一天拖起：先记住它，再跟着指针走。
    if (this.pressed && this.sweepFrom < 0 && this.current >= 0 && this.model?.category && this.handlers().pick
      && Math.abs(this.pointer.x - this.pressed.x) > SWEEP_PX) this.sweepFrom = this.current;
    this.follow(this.pointer);
    if (this.sweepFrom >= 0) this.paintSweep();
  };

  private up = () => {
    if (this.sweepFrom < 0) return;
    const from = this.sweepFrom;
    this.endSweep();
    this.swept = true;
    this.pressed = null;
    this.commit(from);
  };

  private down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    // 按住拖出图外也继续跟着走。
    this.hit.setPointerCapture?.(event.pointerId);
    this.swept = false;
    this.pressed = this.local(event);
    this.move(event);
  };

  private leave = () => {
    this.pointer = null;
    this.pressed = null;
    this.endSweep();
    this.hide();
    this.handlers().axis(null);
    for (const other of groups.get(this.group) ?? []) if (other !== this) other.hide();
  };

  private press = (event: MouseEvent) => {
    const from = this.pressed;
    this.pressed = null;
    if (this.swept) { this.swept = false; return; }
    const at = this.local(event);
    // 拖着看读数松手不算点。
    if (from && Math.hypot(at.x - from.x, at.y - from.y) > 6) return;
    this.commit();
  };

  private key = (event: KeyboardEvent) => {
    const model = this.getModel();
    if (!model?.slots.length) return;
    const last = model.slots.length - 1;
    const steps: Record<string, [number, 1 | -1]> = {
      ArrowLeft: [this.current < 0 ? last : Math.max(0, this.current - 1), -1],
      ArrowRight: [this.current < 0 ? last : Math.min(last, this.current + 1), 1],
      Home: [0, 1],
      End: [last, -1],
    };
    const step = steps[event.key];
    if (event.key === 'Enter' && this.current >= 0) {
      this.commit();
    } else if (event.key === 'Escape' && this.current >= 0) {
      this.leave();
    } else if (step) {
      this.pointer = null;
      this.change(() => this.show(...step) || this.current >= 0);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
}

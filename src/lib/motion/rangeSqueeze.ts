/**
 * 切范围时同一条线左右挤过去：看得更远，原来那几天往右边收窄、更早的从左边进来；看得更近就反过来放开。
 *
 * 两张图的数据有一段是同一段（近 7 天就是近 30 天的最后一截），所以只画范围长的那一张，用一个横竖各自的线性变换，
 * 从「重合的那段正好落在旧图的位置」走到「正好落在新图的位置」：头一帧和旧图一样，最后一帧和新图一样，中间没有淡没再重画。
 * 只映射点的坐标、不缩放画布，线宽、圆点和圆角不变形。图形和颜色直接取 ECharts 已经排好的，不另写一套样式。
 *
 * 坐标字和图区分开：字在两头交替淡出淡进；图区里由这里画，放完撤掉，底下就是新图。
 * 两张图没有重合的一段（换了指标、换了那一天）、有两条纵轴的，返回 null，由调用方走原来的过渡。
 */
import type { EChartsType } from 'echarts/core';
import { quietGlass } from './quietGlass';
import { easeAt, OPEN_EASE } from './timing';

type Line = readonly [scale: number, shift: number];
type View = { x: Line; y: Line };
interface Box { x: number; y: number; width: number; height: number }
/* zrender 的图形：只用到这几样。 */
interface Shape { [key: string]: unknown; points?: ArrayLike<number> | number[][]; stackedOnPoints?: ArrayLike<number>; x?: number; y?: number; width?: number; height?: number; r?: number | number[]; x1?: number; y1?: number; x2?: number; y2?: number }
interface Style { fill?: unknown; stroke?: unknown; lineWidth?: number; opacity?: number; fillOpacity?: number; strokeOpacity?: number; lineDash?: unknown; lineCap?: CanvasLineCap; lineJoin?: CanvasLineJoin }
interface Node { type: string; shape?: Shape; style: Style; ignore?: boolean; invisible?: boolean; parent?: Node & { __ecComponentInfo?: { mainType: string } }; __ecComponentInfo?: { mainType: string }; getComputedTransform: () => number[] | null; buildPath?: (ctx: CanvasRenderingContext2D, shape: Shape) => void }
interface Mark { kind: 'data' | 'grid'; type: string; shape: Shape; style: Style; at: number[] | null; build: (ctx: CanvasRenderingContext2D, shape: Shape) => void }
export interface Scene { box: Box; width: number; height: number; marks: Mark[]; barWidth: number; /** 横轴从小到大的刻度：类目轴是名字，时间轴是两头的时刻。 */ keys: readonly string[] | null; span: readonly [number, number]; xOf: (key: string | number) => number; y: Line }

const SAME: View = { x: [1, 0], y: [1, 0] };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixView = (a: View, b: View, t: number): View => ({ x: [mix(a.x[0], b.x[0], t), mix(a.x[1], b.x[1], t)], y: [mix(a.y[0], b.y[0], t), mix(a.y[1], b.y[1], t)] });
/** 先 `inner` 再 `outer`。 */
const over = (outer: Line, inner: Line): Line => [outer[0] * inner[0], outer[0] * inner[1] + outer[1]];

const homeOf = (node: Node): string => { for (let at: Node | undefined = node; at; at = at.parent) if (at.__ecComponentInfo) return at.__ecComponentInfo.mainType; return ''; };
const copy = (shape: Shape): Shape => ({ ...shape, points: shape.points ? Array.from(shape.points as number[]) as unknown as number[] : undefined, stackedOnPoints: shape.stackedOnPoints ? Array.from(shape.stackedOnPoints) : undefined });

/** 把图上此刻的数据图形和坐标记下来（换数据之前、之后各记一次）。 */
export const sceneOf = (chart: EChartsType): Scene | null => {
  type Axis = { type: string; scale: { getExtent: () => [number, number] } };
  type Grid = { coordinateSystem?: { getRect: () => Box; getCartesians: () => { getAxis: (dim: string) => Axis }[] } };
  const model = (chart as unknown as { getModel: () => { getComponent: (name: string, index?: number) => Grid & { getCategories?: () => string[] } | undefined } }).getModel();
  const grid = model.getComponent('grid')?.coordinateSystem;
  const planes = grid?.getCartesians() ?? [];
  if (!grid || planes.length !== 1) return null;
  const xAxis = planes[0]!.getAxis('x'), yAxis = planes[0]!.getAxis('y');
  const px = (finder: object, value: string | number) => chart.convertToPixel(finder, value as number) as unknown as number;
  const [low, high] = yAxis.scale.getExtent(), [top, bottom] = [px({ yAxisIndex: 0 }, high), px({ yAxisIndex: 0 }, low)];
  if (!(high > low) || !Number.isFinite(top + bottom)) return null;
  const keys = xAxis.type === 'category' ? (model.getComponent('xAxis')?.getCategories?.() ?? []).map(String) : null;
  if (keys ? keys.length < 2 : xAxis.type !== 'time') return null;
  const scale = (bottom - top) / (low - high);
  const marks: Mark[] = [];
  let barWidth = 0;
  for (const node of (chart.getZr().storage as unknown as { getDisplayList: (update?: boolean) => Node[] }).getDisplayList(true)) {
    if (!node.shape || !node.buildPath || node.ignore || node.invisible) continue;
    const home = homeOf(node), kind = ['series', 'markArea', 'markLine'].includes(home) ? 'data' : home === 'yAxis' && node.type === 'line' ? 'grid' : null;
    if (!kind) continue;
    if (home === 'series' && node.type === 'rect') barWidth ||= Math.abs(node.shape.width ?? 0);
    marks.push({ kind, type: node.type, shape: copy(node.shape), style: { ...node.style, ...{ fill: node.style.fill, stroke: node.style.stroke, lineWidth: node.style.lineWidth, opacity: node.style.opacity, fillOpacity: node.style.fillOpacity, strokeOpacity: node.style.strokeOpacity, lineDash: node.style.lineDash, lineCap: node.style.lineCap, lineJoin: node.style.lineJoin } }, at: node.getComputedTransform()?.slice() ?? null, build: node.buildPath.bind(node) });
  }
  const span = xAxis.scale.getExtent(), ends: Line = [px({ xAxisIndex: 0 }, keys ? keys[0]! : span[0]), px({ xAxisIndex: 0 }, keys ? keys[keys.length - 1]! : span[1])];
  const index = keys ? new Map(keys.map((key, at) => [key, at / (keys.length - 1)])) : null;
  const xOf = (key: string | number) => { const share = index ? index.get(String(key)) ?? NaN : (Number(key) - span[0]) / (span[1] - span[0]); return mix(ends[0], ends[1], share); };
  const box = grid.getRect();
  return { box: { x: box.x, y: box.y, width: box.width, height: box.height }, width: chart.getWidth(), height: chart.getHeight(), marks, barWidth, keys, span, xOf, y: [scale, bottom - scale * low] };
};

const lengthOf = (scene: Scene) => (scene.keys ? scene.keys.length : scene.span[1] - scene.span[0]);
/** 同一天、同一个数在 `from` 里的位置 → 在 `to` 里的位置。没有重合的一段返回 null。 */
const align = (from: Scene, to: Scene): View | null => {
  const near = lengthOf(from) < lengthOf(to) ? from : to;
  if (!!from.keys !== !!to.keys) return null;
  const [a, b] = near.keys ? [near.keys[0]!, near.keys[near.keys.length - 1]!] : near.span;
  const [fa, fb, ta, tb] = [from.xOf(a), from.xOf(b), to.xOf(a), to.xOf(b)];
  if (![fa, fb, ta, tb].every(Number.isFinite) || Math.abs(fb - fa) < 1) return null;
  const sx = (tb - ta) / (fb - fa), sy = to.y[0] / from.y[0];
  return { x: [sx, ta - sx * fa], y: [sy, to.y[1] - sy * from.y[1]] };
};

/* ---------- 画 ---------- */
type Stops = { type?: string; x: number; y: number; x2: number; y2: number; global?: boolean; colorStops: { offset: number; color: string }[] };
const paint = (ctx: CanvasRenderingContext2D, value: unknown, box: Box): string | CanvasGradient | null => {
  if (!value || value === 'none' || value === 'transparent') return null;
  if (typeof value === 'string') return value;
  const one = value as Stops;
  if (!one.colorStops) return null;
  const at = one.global ? { x: 0, y: 0, width: 1, height: 1 } : box;
  const gradient = ctx.createLinearGradient(at.x + one.x * at.width, at.y + one.y * at.height, at.x + (one.x2 ?? 0) * at.width, at.y + (one.y2 ?? 1) * at.height);
  for (const stop of one.colorStops) gradient.addColorStop(stop.offset, stop.color);
  return gradient;
};
const draw = (ctx: CanvasRenderingContext2D, mark: Mark, view: View, alpha: number, bar: number) => {
  const x = (value: number) => value * view.x[0] + view.x[1], y = (value: number) => value * view.y[0] + view.y[1];
  const { shape, style, at } = mark, next: Shape = { ...shape };
  let box: Box = { x: 0, y: 0, width: 1, height: 1 };
  ctx.save();
  if (shape.points) {
    const map = (points: ArrayLike<number> | number[][]) => (Array.isArray(points[0]) ? (points as number[][]).map((p) => [x(p[0]!), y(p[1]!)]) : Array.from(points as ArrayLike<number>, (value, i) => (i % 2 ? y(value) : x(value))));
    next.points = map(shape.points) as number[][];
    if (shape.stackedOnPoints) next.stackedOnPoints = map(shape.stackedOnPoints) as number[];
    const flat = (next.points as unknown as (number | number[])[]).flat() as number[];
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    const grow = (list: ArrayLike<number>) => { for (let i = 0; i < list.length; i += 2) { const px = list[i]!, py = list[i + 1]!; if (px < l) l = px; if (px > r) r = px; if (py < t) t = py; if (py > b) b = py; } };
    grow(flat);
    if (next.stackedOnPoints) grow(next.stackedOnPoints);
    box = { x: l, y: t, width: r - l, height: b - t };
  } else if (mark.type === 'rect') {
    const wide = Math.sign(shape.width ?? 1) * bar, middle = x((shape.x ?? 0) + (shape.width ?? 0) / 2);
    Object.assign(next, { x: middle - wide / 2, width: wide, y: y(shape.y ?? 0), height: (shape.height ?? 0) * view.y[0] });
    box = next as unknown as Box;
  } else if (mark.type === 'line') {
    Object.assign(next, { x1: x(shape.x1 ?? 0), x2: x(shape.x2 ?? 0), y1: y(shape.y1 ?? 0), y2: y(shape.y2 ?? 0) });
  } else if (at) {
    // 数据点：挪位置，大小不变。
    ctx.transform(at[0]!, at[1]!, at[2]!, at[3]!, x(at[4]!), y(at[5]!));
  }
  ctx.beginPath();
  mark.build(ctx, next);
  const fill = paint(ctx, style.fill, box), stroke = paint(ctx, style.stroke, box), whole = alpha * (style.opacity ?? 1);
  if (fill) { ctx.fillStyle = fill; ctx.globalAlpha = whole * (style.fillOpacity ?? 1); ctx.fill(); }
  if (stroke && style.lineWidth !== 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (style.lineWidth ?? 1) / (at && !shape.points && mark.type !== 'rect' && mark.type !== 'line' ? Math.abs(at[0]!) || 1 : 1);
    ctx.lineCap = style.lineCap ?? 'butt';
    ctx.lineJoin = style.lineJoin ?? 'bevel';
    const width = style.lineWidth ?? 1, dash = style.lineDash;
    ctx.setLineDash(Array.isArray(dash) ? dash : dash === 'dashed' ? [4 * width, 2 * width] : dash === 'dotted' ? [width] : []);
    ctx.globalAlpha = whole * (style.strokeOpacity ?? 1);
    ctx.stroke();
  }
  ctx.restore();
};

/** 图区以外（坐标字）才露出来的裁切。 */
const outside = ({ x, y, width, height }: Box, scene: Scene) => {
  const [l, t, r, b] = [x - 1, y - 9, x + width + 9, y + height + 2], [w, h] = [scene.width, scene.height];
  return `polygon(evenodd, 0 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
};

export interface Squeeze { /** 又换了范围：从此刻的样子接着走。 */ now: () => { scene: Scene; view: View; bar: number }; stop: () => void }

/**
 * `before` 是换之前记下的（或者上一段放到一半的样子），`after` 是换好以后的。`ghost` 是旧图的拷贝，`layer` 是新图那一层，
 * 这里只让它们露出坐标字并交替淡掉，图区由画布接管。返回 null = 接不起来。
 */
export const squeeze = (host: HTMLElement, layer: HTMLElement, ghost: HTMLElement, before: { scene: Scene; view: View; bar: number }, after: Scene, ms: number, ready: Promise<void>, done: () => void): Squeeze | null => {
  const from = before.scene, wider = lengthOf(after) > lengthOf(from);
  // 放到一半又换回原来那档：两头是同一张图，顺着来路走回去；停稳时长度一样（换了一天、换了指标）的才算接不起来。
  const back = lengthOf(after) === lengthOf(from) && before.view !== SAME && (from.keys && after.keys ? from.keys[0] === after.keys[0] : from.span[0] === after.span[0]);
  const link = back ? align(from, after) : lengthOf(after) === lengthOf(from) ? null : wider ? align(after, from) : align(from, after);
  if (!link) return null;
  const scene = wider ? after : from;
  const start: View = wider ? { x: over(before.view.x, link.x), y: over(before.view.y, link.y) } : before.view, end = wider ? SAME : link;
  const bars = [before.bar, after.barWidth] as const;
  const canvas = document.createElement('canvas'), density = Math.min(2, window.devicePixelRatio || 1), ctx = canvas.getContext('2d');
  if (!ctx) return null;
  canvas.width = Math.round(after.width * density);
  canvas.height = Math.round(after.height * density);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'swap-chart-squeeze';
  host.appendChild(canvas);
  const grid = (one: Scene) => one.marks.filter((mark) => mark.kind === 'grid');
  const data = scene.marks.filter((mark) => mark.kind === 'data'), [oldGrid, newGrid] = [grid(from), grid(after)], { box } = after;
  let view = start, bar = bars[0], frame = 0, share = 0;
  const show = () => {
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.clearRect(0, 0, after.width, after.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x - 1, box.y - 9, box.width + 10, box.height + 11);
    ctx.clip();
    for (const mark of oldGrid) if (share < 1) draw(ctx, mark, SAME, 1 - share, 0);
    for (const mark of newGrid) if (share > 0) draw(ctx, mark, SAME, share, 0);
    for (const mark of data) draw(ctx, mark, view, 1, bar);
    ctx.restore();
  };
  const cut = outside(box, after);
  layer.style.clipPath = cut;
  ghost.style.clipPath = cut;
  const words = [
    ghost.animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration: ms, fill: 'forwards' }),
    layer.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.85 }, { opacity: 1 }], { duration: ms, fill: 'backwards' }),
  ];
  let live = true;
  const stop = () => { live = false; cancelAnimationFrame(frame); canvas.remove(); layer.style.clipPath = ''; words.forEach((one) => one.cancel()); };
  show();
  // 停在头一帧（和旧图一样），等屏幕里别的图也换好，一起动。
  words.forEach((one) => one.pause());
  let born = 0;
  const step = (now: number) => {
    const time = Math.min(1, Math.max(0, (now - born) / ms));
    share = easeAt(OPEN_EASE, time);
    view = mixView(start, end, share);
    bar = mix(bars[0], bars[1], share);
    show();
    if (time < 1) { frame = requestAnimationFrame(step); return; }
    stop();
    done();
  };
  void ready.then(() => {
    if (!live) return;
    quietGlass(ms);
    words.forEach((one) => one.play());
    born = performance.now();
    frame = requestAnimationFrame(step);
  });
  return { now: () => ({ scene, view, bar }), stop };
};
export const restOf = (scene: Scene) => ({ scene, view: SAME, bar: scene.barWidth });

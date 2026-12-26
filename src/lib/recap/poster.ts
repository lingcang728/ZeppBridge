/* 年度回顾的分享图（1080×1350，竖图在 Reddit 和手机上都不被裁）。在本机画布上画，
 * 字和牌面是同一份（view.ts）。版式：标题和日期 → 运动次数和地图 → 三个总数 → 全年格子 → 三项之最 → 三项日常 → 风格 → 品牌。
 * 每行只放三个数，数字大、单位小，上下三栏对齐；其余的数在各自的牌上，不全塞进来。放不下先缩字号，不截断数字。
 * `at` 是动画放到第几毫秒；不给就是完整的图，存下来、复制走的都是完整的图。 */
import { drawBadge, drawFigure, drawMap, figureColumns, figureFits, FIGURE_ROWS, sweep } from './pixel';
import type { RecapView } from './view';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1350;
/** 整段动画多长：一段接一段浮出来。前面几张都揭晓过的数，这里不再卖关子。 */
export const POSTER_MS = 3400;
const PAD = 72;
const INNER = POSTER_WIDTH - PAD * 2;
const COLUMN = INNER / 3;
const BG = '#15171c';
const INK = 'rgba(255, 255, 255, .95)';
const MUTED = 'rgba(255, 255, 255, .6)';
const RULE = 'rgba(255, 255, 255, .12)';
const ACCENT = '#e9a95c';
const FONT = "'MiSans', 'Microsoft YaHei', 'Segoe UI', sans-serif";
type Ctx = CanvasRenderingContext2D;

const progress = (at: number, start: number, ms: number) => Math.min(1, Math.max(0, (at - start) / ms));
/** 从 `start` 起淡入并上移到位；没到时间就不画。 */
const enter = (ctx: Ctx, at: number, start: number, draw: () => void) => {
  const shown = 1 - (1 - progress(at, start, 520)) ** 3;
  if (!shown) return;
  ctx.save();
  ctx.globalAlpha = shown;
  ctx.translate(0, (1 - shown) * 18);
  draw();
  ctx.restore();
};

const text = (ctx: Ctx, value: string, x: number, y: number, size: number, options: { weight?: number; color?: string; max?: number; align?: CanvasTextAlign } = {}) => {
  const { weight = 400, color = INK, max = INNER, align = 'left' } = options;
  let fitted = size;
  do { ctx.font = `${weight} ${fitted}px ${FONT}`; } while (ctx.measureText(value).width > max && (fitted -= 1) > size * 0.45);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
  ctx.textAlign = 'left';
};

/** 「7 小时 22 分」拆成大的数字和小的单位。 */
const piecesOf = (value: string) => (value.match(/\d+(?:[.,:'\s\u202f\u00a0]\d+)*|\D+/g) ?? []).map((piece) => ({ number: /^\d/.test(piece), text: piece.trim() })).filter((piece) => piece.text);
/** 一个数：数字大、单位小，放不下整个等比缩。 */
const drawValue = (ctx: Ctx, value: string, x: number, y: number, size: number, max: number) => {
  const pieces = piecesOf(value);
  const fontOf = (big: boolean, scale: number) => `700 ${size * scale * (big ? 1 : 0.5)}px ${FONT}`;
  const widthAt = (scale: number) => pieces.reduce((sum, piece, index) => {
    ctx.font = fontOf(piece.number, scale);
    return sum + ctx.measureText(piece.text).width + (index ? size * scale * 0.13 : 0);
  }, 0);
  let scale = 1;
  while (widthAt(scale) > max && scale > 0.45) scale -= 0.03;
  const height = size * scale;
  let left = x;
  ctx.fillStyle = INK;
  pieces.forEach((piece, index) => {
    if (index) left += height * 0.13;
    ctx.font = fontOf(piece.number, scale);
    ctx.fillText(piece.text, left, y);
    left += ctx.measureText(piece.text).width;
  });
};

interface Cell { value: string; label: string; /** 放得下才写在名称后面。 */ extra?: string }
const ROW_HEIGHT = 92;
const drawRow = (ctx: Ctx, cells: Cell[], top: number, at: number, start: number) => cells.forEach((cell, index) => {
  const x = PAD + index * COLUMN;
  enter(ctx, at, start + index * 110, () => {
    drawValue(ctx, cell.value, x, top + 50, 58, COLUMN - 40);
    ctx.font = `400 25px ${FONT}`;
    const long = cell.extra ? `${cell.label} · ${cell.extra}` : cell.label;
    text(ctx, ctx.measureText(long).width <= COLUMN - 24 ? long : cell.label, x, top + 90, 25, { color: MUTED, max: COLUMN - 24 });
  });
});

const LEGEND_ROW = 34;
/** 图例一行排不下就换行，一类都不丢。 */
const legendRows = (ctx: Ctx, view: RecapView) => {
  const rows: { label: string; color: string; x: number }[][] = [[]];
  let x = PAD;
  ctx.font = `400 22px ${FONT}`;
  for (const item of view.legend) {
    const label = `${item.label} ${item.count}`;
    const width = 26 + ctx.measureText(label).width;
    if (x > PAD && x + width > POSTER_WIDTH - PAD) { rows.push([]); x = PAD; }
    rows[rows.length - 1]!.push({ label, color: item.color, x });
    x += width + 24;
  }
  return rows;
};

const PITCH = INNER / 54;
const drawYear = (ctx: Ctx, view: RecapView, top: number, at: number, start: number) => {
  const size = PITCH - 3.4;
  const lit = progress(at, start, 1200);
  const box = (cell: RecapView['cells'][number], color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(PAD + cell.week * PITCH, top + cell.weekday * PITCH, size, size, 3);
    ctx.fill();
  };
  enter(ctx, at, start - 300, () => { for (const cell of view.cells) box(cell, `rgba(255, 255, 255, ${cell.future ? 0.04 : 0.1})`); });
  ctx.save();
  for (const cell of view.cells) {
    const shade = cell.color ? sweep(cell.week / 53, cell.week, cell.weekday, lit) : 0;
    if (!cell.color || !shade) continue;
    ctx.globalAlpha = shade;
    box(cell, cell.color);
  }
  ctx.restore();
  legendRows(ctx, view).forEach((row, index) => enter(ctx, at, start + 600 + index * 120, () => {
    const y = top + PITCH * 7 + 36 + index * LEGEND_ROW;
    for (const item of row) {
      ctx.fillStyle = item.color;
      ctx.beginPath(); ctx.roundRect(item.x, y - 16, 16, 16, 4); ctx.fill();
      text(ctx, item.label, item.x + 26, y, 22, { color: MUTED });
    }
  }));
};

/* 地图点很多，动画里每一帧都要用：画好一张存着。 */
const MAP_WIDTH = 520;
const maps = new WeakMap<RecapView, { canvas: HTMLCanvasElement; height: number }>();
const mapOf = (view: RecapView) => {
  const known = maps.get(view);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = MAP_WIDTH;
  canvas.height = MAP_WIDTH;
  const ctx = canvas.getContext('2d');
  const height = ctx ? drawMap(ctx, view.places.cells, 0, 0, MAP_WIDTH, { land: 'rgba(255, 255, 255, .26)', spot: ACCENT }) : 0;
  const made = { canvas, height };
  maps.set(view, made);
  return made;
};

export const drawPoster = (canvas: HTMLCanvasElement, view: RecapView, icon: HTMLImageElement | null, /** 右下角署名；没有就空着。 */ who = '', at = Infinity) => {
  if (canvas.width !== POSTER_WIDTH || canvas.height !== POSTER_HEIGHT) { canvas.width = POSTER_WIDTH; canvas.height = POSTER_HEIGHT; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  ctx.font = `400 26px ${FONT}`;
  const rangeWidth = ctx.measureText(view.range).width;
  text(ctx, view.title, PAD, 130, 68, { weight: 800, max: INNER - rangeWidth - 40 });
  text(ctx, view.range, POSTER_WIDTH - PAD, 126, 26, { color: MUTED, align: 'right' });

  /* 每一段只在有东西时才排；段与段之间的空白最后按剩下的高度分。 */
  const blocks: { height: number; /** 上面画一条线。 */ ruled?: boolean; draw: (top: number, start: number) => void; /** 这一段开始多久后轮到下一段。 */ then: number }[] = [];
  const count = view.totals.find((stat) => stat.key === 'workouts');
  const map = view.places.tracks > 0;
  if (count) {
    blocks.push({ height: map ? 250 : 170, then: 550, draw: (top, start) => {
      const room = map ? INNER - MAP_WIDTH - 40 : INNER;
      const base = top + (map ? 242 : 162);
      if (figureFits(count.value)) {
        const cell = Math.min(22, room / figureColumns(count.value));
        drawFigure(ctx, count.value, PAD, base - 48 - FIGURE_ROWS * cell, cell, { color: ACCENT, ink: 'ZEPPBRIDGE', lit: progress(at, start, 1100), base: 0.62 });
      } else enter(ctx, at, start, () => text(ctx, count.value, PAD, base - 48, 130, { weight: 800, color: ACCENT, max: room }));
      enter(ctx, at, start + 300, () => text(ctx, count.label, PAD, base, 28, { color: MUTED, max: room }));
      if (!map) return;
      enter(ctx, at, start + 200, () => ctx.drawImage(mapOf(view).canvas, POSTER_WIDTH - PAD - MAP_WIDTH, top));
      const line = `${view.places.count.big} ${view.places.count.small} · ${view.places.tracksText}`;
      enter(ctx, at, start + 500, () => text(ctx, line, POSTER_WIDTH - PAD, base, 26, { weight: 700, color: ACCENT, max: MAP_WIDTH, align: 'right' }));
    } });
  }
  const totals = [...view.travelled.filter((stat) => stat.key === 'distance'), ...view.totals.filter((stat) => stat.key !== 'workouts'), ...view.travelled.filter((stat) => stat.key !== 'distance')].slice(0, 3);
  const joined = (stat: { value: string; unit: string }) => (stat.unit ? `${stat.value} ${stat.unit}` : stat.value);
  if (totals.length) blocks.push({ height: ROW_HEIGHT, then: 350, draw: (top, start) => drawRow(ctx, totals.map((stat) => ({ value: joined(stat), label: stat.label })), top, at, start) });
  if (view.legend.length) {
    blocks.push({ height: PITCH * 7 + 40 + (legendRows(ctx, view).length - 1) * LEGEND_ROW, then: 750, draw: (top, start) => { drawYear(ctx, view, top, at, start); } });
  }
  const records = view.records.slice(0, 3);
  if (records.length) blocks.push({ height: ROW_HEIGHT, ruled: true, then: 300, draw: (top, start) => drawRow(ctx, records.map((record) => ({ value: record.value, label: record.label, extra: record.date })), top, at, start) });
  const body = view.body.filter((stat) => stat.key !== 'days').slice(0, 3);
  if (body.length) blocks.push({ height: ROW_HEIGHT, ruled: true, then: 350, draw: (top, start) => drawRow(ctx, body.map((stat) => ({ value: joined(stat), label: stat.label })), top, at, start) });
  if (view.part) {
    const { part } = view;
    const side = 124;
    blocks.push({ height: side, ruled: true, then: 0, draw: (top, start) => {
      if (at >= start) drawBadge(ctx, part.key, part.trait, PAD, top, side, progress(at, start, 800));
      const x = PAD + side + 30;
      enter(ctx, at, start + 500, () => {
        text(ctx, part.title, x, top + 58, 44, { weight: 800, color: ACCENT, max: INNER - side - 30 });
        text(ctx, part.why, x, top + 100, 26, { color: MUTED, max: INNER - side - 30 });
      });
    } });
  }
  const from = 178;
  const to = POSTER_HEIGHT - 118;
  const used = blocks.reduce((sum, block) => sum + block.height, 0);
  const gap = Math.min(96, Math.max(20, (to - from - used) / Math.max(1, blocks.length)));
  let y = from;
  let start = 250;
  for (const block of blocks) {
    if (block.ruled) enter(ctx, at, start, () => { ctx.fillStyle = RULE; ctx.fillRect(PAD, y - gap / 2, INNER, 2); });
    block.draw(y, start);
    y += block.height + gap;
    start += block.then;
  }

  const size = 52;
  const base = POSTER_HEIGHT - 56;
  if (icon) ctx.drawImage(icon, PAD, base - 40, size, size);
  text(ctx, 'ZeppBridge', PAD + (icon ? size + 16 : 0), base, 32, { weight: 700 });
  if (who) text(ctx, who, POSTER_WIDTH - PAD, base, 28, { weight: 600, color: MUTED, max: INNER * 0.6, align: 'right' });
};

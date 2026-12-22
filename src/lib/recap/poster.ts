/* 年度回顾的分享图（1080×1350，竖图在 Reddit 和手机上都不被裁）。在本机画布上画，
 * 字和牌面是同一份（view.ts）。版式：标题和日期 → 数字和地图 → 四个总数 → 全年格子 → 最远的几次 → 作息 → 品牌。
 * 只用平涂色、细线和三种字重；放不下先缩字号，不截断数字。 */
import { LAND_COLUMNS, LAND_FIRST_ROW, LAND_ROWS, landDots } from './landDots';
import type { RecapView, Stat } from './view';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1350;
const PAD = 64;
const INNER = POSTER_WIDTH - PAD * 2;
const BG = '#15171c';
const INK = 'rgba(255, 255, 255, .95)';
const MUTED = 'rgba(255, 255, 255, .6)';
const RULE = 'rgba(255, 255, 255, .13)';
const ACCENT = '#e9a95c';
const FONT = "'MiSans', 'Microsoft YaHei', 'Segoe UI', sans-serif";
type Ctx = CanvasRenderingContext2D;

const text = (ctx: Ctx, value: string, x: number, y: number, size: number, options: { weight?: number; color?: string; max?: number; align?: CanvasTextAlign } = {}) => {
  const { weight = 400, color = INK, max = INNER, align = 'left' } = options;
  let fitted = size;
  do { ctx.font = `${weight} ${fitted}px ${FONT}`; } while (ctx.measureText(value).width > max && (fitted -= 1) > size * 0.45);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
  ctx.textAlign = 'left';
  return ctx.measureText(value).width;
};
const rule = (ctx: Ctx, y: number) => { ctx.fillStyle = RULE; ctx.fillRect(PAD, y, INNER, 2); };
const dot = (ctx: Ctx, x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };

const drawMap = (ctx: Ctx, view: RecapView, x: number, y: number, width: number) => {
  const step = width / LAND_COLUMNS;
  ctx.fillStyle = 'rgba(255, 255, 255, .27)';
  for (const [column, row] of landDots()) dot(ctx, x + (column + 0.5) * step, y + (row + 0.5) * step, step * 0.32);
  for (const cell of view.places.cells) {
    const cx = x + (cell.column + 0.5) * step;
    const cy = y + (cell.row - LAND_FIRST_ROW + 0.5) * step;
    const r = step * Math.min(1.7, 0.8 + Math.log10(cell.count + 1) * 0.5);
    ctx.fillStyle = 'rgba(233, 169, 92, .3)'; dot(ctx, cx, cy, r * 2.1);
    ctx.fillStyle = ACCENT; dot(ctx, cx, cy, r);
  }
  return LAND_ROWS * step;
};

const drawStats = (ctx: Ctx, stats: Stat[], top: number, size: number) => {
  const width = INNER / Math.max(1, stats.length);
  stats.forEach((stat, index) => {
    const x = PAD + index * width;
    text(ctx, stat.unit ? `${stat.value} ${stat.unit}` : stat.value, x, top + size, size, { weight: 700, max: width - 20 });
    text(ctx, stat.label, x, top + size + 38, 24, { color: MUTED, max: width - 20 });
  });
};

const LEGEND_ROW = 32;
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
    x += width + 26;
  }
  return rows;
};

const drawYear = (ctx: Ctx, view: RecapView, top: number) => {
  const pitch = INNER / 54;
  const size = pitch - 3.4;
  for (const cell of view.cells) {
    ctx.fillStyle = cell.color ?? `rgba(255, 255, 255, ${cell.future ? 0.04 : 0.1})`;
    ctx.beginPath();
    ctx.roundRect(PAD + cell.week * pitch, top + cell.weekday * pitch, size, size, 3);
    ctx.fill();
  }
  legendRows(ctx, view).forEach((row, index) => {
    const y = top + pitch * 7 + 30 + index * LEGEND_ROW;
    for (const item of row) {
      ctx.fillStyle = item.color;
      ctx.beginPath(); ctx.roundRect(item.x, y - 16, 16, 16, 4); ctx.fill();
      text(ctx, item.label, item.x + 26, y, 22, { color: MUTED });
    }
  });
};

export const drawPoster = (canvas: HTMLCanvasElement, view: RecapView, icon: HTMLImageElement | null) => {
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  ctx.font = `400 26px ${FONT}`;
  const rangeWidth = ctx.measureText(view.range).width;
  text(ctx, view.title, PAD, 122, 68, { weight: 800, max: INNER - rangeWidth - 40 });
  text(ctx, view.range, POSTER_WIDTH - PAD, 118, 26, { color: MUTED, align: 'right' });

  /* 每一段只在有东西时才排；段与段之间的空白最后按剩下的高度分。 */
  const blocks: { height: number; draw: (top: number) => void }[] = [];
  const map = view.places.tracks > 0;
  if (map || view.travelled.length) {
    const mapWidth = 560;
    blocks.push({ height: map ? 272 : 110, draw: (top) => {
      if (!map) { drawStats(ctx, view.travelled, top, 52); return; }
      view.travelled.forEach((stat, index) => {
        const y = top + index * 96;
        text(ctx, `${stat.value} ${stat.unit}`, PAD, y + 40, 44, { weight: 700, max: INNER - mapWidth - 30 });
        text(ctx, stat.label, PAD, y + 74, 22, { color: MUTED, max: INNER - mapWidth - 30 });
      });
      const x = POSTER_WIDTH - PAD - mapWidth;
      const height = drawMap(ctx, view, x, top + 4, mapWidth);
      const line = `${view.places.count.big} ${view.places.count.small} · ${view.places.tracksText}`;
      text(ctx, line, POSTER_WIDTH - PAD, top + height + 40, 26, { weight: 700, color: ACCENT, max: mapWidth, align: 'right' });
    } });
  }
  if (view.totals.length) {
    blocks.push({ height: 98, draw: (top) => drawStats(ctx, view.totals, top, 60) });
    blocks.push({ height: 168 + (legendRows(ctx, view).length - 1) * LEGEND_ROW, draw: (top) => { drawYear(ctx, view, top); } });
  }
  if (view.records.length) {
    const rows = view.records.slice(0, 4);
    const width = INNER / rows.length;
    blocks.push({ height: 106, draw: (top) => rows.forEach((record, index) => {
      const x = PAD + index * width;
      text(ctx, record.label, x, top + 22, 22, { color: MUTED, max: width - 20 });
      text(ctx, record.value, x, top + 68, 40, { weight: 700, max: width - 20 });
      text(ctx, record.date, x, top + 102, 22, { color: MUTED, max: width - 20 });
    }) });
  }
  if (view.body.length) blocks.push({ height: 84, draw: (top) => drawStats(ctx, view.body, top, 46) });
  if (view.part) {
    const { part } = view;
    blocks.push({ height: 86, draw: (top) => {
      text(ctx, part.title, PAD, top + 40, 44, { weight: 800, color: ACCENT });
      text(ctx, part.lines.join(' · '), PAD, top + 80, 26, { color: MUTED });
    } });
  }
  const from = 158;
  const to = POSTER_HEIGHT - 120;
  const used = blocks.reduce((sum, block) => sum + block.height, 0);
  const gap = Math.min(96, Math.max(20, (to - from - used) / Math.max(1, blocks.length)));
  let y = from;
  for (const block of blocks) {
    rule(ctx, y);
    block.draw(y + gap / 2);
    y += block.height + gap;
  }

  const size = 52;
  const base = POSTER_HEIGHT - 52;
  if (icon) ctx.drawImage(icon, PAD, base - 40, size, size);
  text(ctx, 'ZeppBridge', PAD + (icon ? size + 16 : 0), base, 32, { weight: 700 });
  text(ctx, 'zeppbridge.com', POSTER_WIDTH - PAD, base, 26, { color: MUTED, align: 'right' });
};

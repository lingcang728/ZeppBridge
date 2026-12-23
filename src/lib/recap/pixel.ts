/* 年度回顾的像素画法：大数字由很小的等宽字拼成，图案一格一格点亮。牌面、牌背和海报共用。
 * `lit` 是点亮的进度（0–1）：没点亮的格子留着淡淡的底，图形从一开始就看得见。 */
import { CELL_DOTS, cellCentre, coarseLand, fineLand, LAND_COLUMNS, LAND_ROWS, litCells, SPLIT } from './landDots';
import type { Camera } from './mapCamera';
import { BITMAP_SIZE, BITMAPS, DIGITS, type BitmapName } from './bitmaps';
import type { RecapCell } from '../../types/recap';
import type { DayCell, DayPart } from './view';

type Ctx = CanvasRenderingContext2D;
export interface BitmapInk { '#': string; o: string; '+': string }

const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";
const UNLIT = 0.16;
/** 每格固定的先后（0–1），看着是随机的，每次都一样。 */
const jitter = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const level = (at: number, lit: number) => (lit >= 1 ? 1 : UNLIT + (1 - UNLIT) * Math.min(1, Math.max(0, (lit * 1.25 - at) / 0.25)));

/** 从左到右扫过去的点亮：`at` 是横向的位置（0–1），带一点固定的先后错落。没扫到是 0。 */
export const sweep = (at: number, x: number, y: number, lit: number) => (lit >= 1 ? 1 : Math.min(1, Math.max(0, (lit * 1.2 - at * 0.8 - jitter(x, y) * 0.2) / 0.2)));
export const CALENDAR = { width: 354, height: 124 };

export const figureFits = (value: string) => [...value].every((char) => /\s/.test(char) || char in DIGITS);
const glyphOf = (char: string) => DIGITS[/\s/.test(char) ? ' ' : char] ?? DIGITS[' ']!;
export const figureColumns = (value: string) => [...value].reduce((sum, char) => sum + glyphOf(char)[0]!.length + 1, -1);
export const FIGURE_ROWS = 7;

/** 用小字拼一个数。`cell` 是点阵一格的边长，每格里再排 `fine × fine` 个小字。 */
export const drawFigure = (ctx: Ctx, value: string, x: number, y: number, cell: number, options: { color: string; ink: string; lit?: number; fine?: number; /** 字底下那层色块多实。小字号要实一点才看得清数。 */ base?: number }) => {
  const { color, ink, lit = 1, fine = 2, base = 0.3 } = options;
  const size = cell / fine;
  const total = figureColumns(value);
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `700 ${(size * 1.12).toFixed(1)}px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let left = 0;
  let next = 0;
  for (const char of value) {
    const glyph = glyphOf(char);
    glyph.forEach((row, gy) => [...row].forEach((bit, gx) => {
      if (bit !== '#') return;
      for (let fy = 0; fy < fine; fy += 1) for (let fx = 0; fx < fine; fx += 1) {
        const px = x + (left + gx) * cell + (fx + 0.5) * size;
        const py = y + gy * cell + (fy + 0.5) * size;
        const shade = level((left + gx) / total * 0.7 + jitter(px, py) * 0.3, lit);
        ctx.globalAlpha = shade * base;
        ctx.fillRect(px - size / 2, py - size / 2, size + 0.5, size + 0.5);
        ctx.globalAlpha = shade;
        ctx.fillText(ink[next % ink.length]!, px, py + size * 0.04);
        next += 1;
      }
    }));
    left += glyph[0]!.length + 1;
  }
  ctx.restore();
};

/** 一格一格的图案，左上角在 (x, y)；从上往下点亮，`across` 改成从左往右。 */
export const drawBitmap = (ctx: Ctx, name: BitmapName, x: number, y: number, cell: number, ink: BitmapInk, lit = 1, across = false) => {
  const gap = Math.max(0.6, cell * 0.12);
  ctx.save();
  BITMAPS[name].forEach((row, gy) => [...row].forEach((bit, gx) => {
    if (bit === '.') return;
    ctx.globalAlpha = level(across ? gx / BITMAP_SIZE * 0.85 + jitter(gx, gy) * 0.15 : gy / BITMAP_SIZE * 0.6 + jitter(gx, gy) * 0.4, lit);
    ctx.fillStyle = ink[bit as keyof BitmapInk];
    ctx.fillRect(x + gx * cell + gap / 2, y + gy * cell + gap / 2, cell - gap, cell - gap);
  }));
  ctx.restore();
};

const LAMP = '#ffc53d';
/** 灯管通电：闪两下再稳住。 */
const lampAt = (p: number) => {
  if (p <= 0) return 0;
  if (p < 0.14) return 0.7;
  if (p < 0.28) return 0.12;
  if (p < 0.4) return 0.85;
  if (p < 0.5) return 0.35;
  return 1;
};
/** 全年格子：一行一个月、一格一天，整块缩放着居左放进 `width × height`。空格子一直在，有运动的从左到右点亮。 */
export const drawCalendar = (ctx: Ctx, cells: readonly DayCell[], months: readonly string[], width: number, height: number, options: { ink: string; font: string; lit?: number; streak?: { from: string; to: string } | null }) => {
  const { ink, font, streak = null } = options;
  const whole = options.lit ?? 1;
  /* 有连续的那一段时分三步：先整片点亮；再整片暗下去；然后那一整条像灯管一样闪两下、通电亮起来，别的停在暗处衬着它。 */
  const lit = streak ? Math.min(1, whole / 0.58) : whole;
  const dim = streak ? 1 - 0.62 * Math.min(1, Math.max(0, (whole - 0.6) / 0.12)) : 1;
  const power = streak ? lampAt((whole - 0.76) / 0.24) : 0;
  const inRun = (cell: DayCell) => !!streak && cell.date >= streak.from && cell.date <= streak.to;
  const scale = Math.min(width / CALENDAR.width, height / CALENDAR.height);
  ctx.save();
  ctx.translate(0, (height - CALENDAR.height * scale) / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = ink;
  ctx.font = `400 8px ${font}`;
  ctx.globalAlpha = 0.66;
  months.forEach((month, index) => ctx.fillText(month, 0, index * 10.4 + 7.4));
  /* 灯光垫在格子底下：格子之间的缝也亮着，才是「一整条」。跨月的一段一行一条。 */
  if (streak && power) {
    ctx.save();
    ctx.globalAlpha = power;
    ctx.fillStyle = LAMP;
    ctx.shadowColor = LAMP;
    ctx.shadowBlur = 9 * scale * (ctx.getTransform().a / scale);
    for (let month = 0; month < 12; month += 1) {
      const row = cells.filter((cell) => cell.month === month && inRun(cell));
      if (row.length) for (let pass = 0; pass < 2; pass += 1) ctx.fillRect(44 + (row[0]!.day - 1) * 10 - 1, month * 10.4 - 1, row.length * 10 + 0.4, 10.4);
    }
    ctx.restore();
  }
  for (const cell of cells) {
    const x = 44 + (cell.day - 1) * 10;
    const y = cell.month * 10.4;
    const lamp = inRun(cell) ? power : 0;
    ctx.fillStyle = ink;
    ctx.globalAlpha = (cell.future ? 0.05 : 0.12) * (1 - lamp);
    ctx.fillRect(x, y, 8.4, 8.4);
    const shade = cell.color ? sweep((cell.day - 1) / 30, cell.month, cell.day, lit) : 0;
    if (!cell.color || !shade) continue;
    ctx.fillStyle = cell.color;
    ctx.globalAlpha = shade * (dim + (1 - dim) * lamp);
    ctx.fillRect(x, y, 8.4, 8.4);
  }
  ctx.restore();
};

/** 盖在数字上的一层像素块，从左到右一块块缩掉，露出底下的数。 */
export const drawVeil = (ctx: Ctx, width: number, height: number, color: string, lit: number) => {
  if (lit >= 1) return;
  const rows = 5;
  const cell = height / rows;
  const columns = Math.ceil(width / cell);
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < columns; x += 1) {
    const left = 1 - sweep(x / columns, x, y, lit);
    if (!left) continue;
    const size = cell * left + (left === 1 ? 0.6 : 0);
    ctx.fillStyle = color;
    ctx.fillRect(x * cell + (cell - size) / 2, y * cell + (cell - size) / 2, size, size);
    // 每块深浅差一点点，看得出是一格一格的。
    ctx.fillStyle = `rgba(255, 255, 255, ${(jitter(x + 3, y) * 0.16).toFixed(3)})`;
    ctx.fillRect(x * cell + (cell - size) / 2, y * cell + (cell - size) / 2, size, size);
  }
};

/** 亮相那一下：一圈方块从正中弹出去，越远越小，放完什么都不剩。 */
export const drawBurst = (ctx: Ctx, width: number, height: number, tones: readonly string[], lit: number) => {
  if (lit <= 0 || lit >= 1) return;
  const out = 1 - (1 - lit) ** 3;
  const count = 22;
  for (let n = 0; n < count; n += 1) {
    const angle = (n + jitter(n, 1) * 0.6) / count * Math.PI * 2;
    const reach = (0.3 + jitter(n, 2) * 0.2) * out + 0.1;
    const size = height * (0.05 + jitter(n, 3) * 0.045) * (1 - lit ** 2);
    ctx.fillStyle = tones[n % tones.length]!;
    ctx.fillRect(width / 2 + Math.cos(angle) * reach * width - size / 2, height / 2 + Math.sin(angle) * reach * height - size / 2, size, size);
  }
};

/** 牌背：一层点阵底，正中是这张牌自己的图案，四边一圈断续的格子。 */
export const drawBack = (ctx: Ctx, width: number, height: number, name: BitmapName, ink: BitmapInk) => {
  const columns = 24;
  const cell = width / columns;
  const rows = Math.round(height / cell);
  const left = Math.floor((columns - BITMAP_SIZE) / 2);
  const top = Math.floor((rows - BITMAP_SIZE) / 2) - 1;
  const gap = cell * 0.12;
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < columns; x += 1) {
    const inside = x >= left - 1 && x <= left + BITMAP_SIZE && y >= top - 1 && y <= top + BITMAP_SIZE;
    if (inside) continue;
    const edge = Math.min(x, y, columns - 1 - x, rows - 1 - y);
    const seed = jitter(x, y);
    const block = edge === 1 && (x + y) % 2 === 0;
    ctx.fillStyle = seed > 0.93 ? ink.o : ink['#'];
    ctx.globalAlpha = block ? 0.55 : seed > 0.93 ? 0.7 : 0.16;
    const size = block || seed > 0.93 ? cell - gap : cell * 0.22;
    ctx.fillRect(x * cell + (cell - size) / 2, y * cell + (cell - size) / 2, size, size);
  }
  ctx.globalAlpha = 1;
  drawBitmap(ctx, name, left * cell, top * cell, cell, ink);
};

interface MapColors { land: string; spot: string }
const SPLIT_FROM = 100;
const SPLIT_TO = 52;
const DOT = 0.72;

/** 点阵世界地图。推近时每个粗点裂成 3×3 个细点，海岸线跟着变细；去过的地方仍是后端给的 3° 粗格，看不出具体位置。
 *  `camera` 不给就是整个世界；`home` 是要框起来的那一格，`framed` 是取景角收拢的进度。 */
export const drawMap = (ctx: Ctx, cells: readonly RecapCell[], x: number, y: number, width: number, colors: MapColors, view: { height?: number; camera?: Camera; lit?: number; home?: RecapCell | null; framed?: number } = {}) => {
  const camera = view.camera ?? { x: LAND_COLUMNS / 2, y: LAND_ROWS / 2, span: LAND_COLUMNS };
  const { lit = 1, home = null, framed = 0 } = view;
  const step = width / camera.span;
  const height = view.height ?? LAND_ROWS * step;
  /** 裂开了多少：0 是一整个粗点，1 是九个细点。 */
  const split = Math.min(1, Math.max(0, (SPLIT_FROM - camera.span) / (SPLIT_FROM - SPLIT_TO)));
  /** 经纬度直接当横竖坐标，离赤道越远越被压扁；推近以后按所在纬度拉回来。 */
  const latitude = 81 - camera.y * 360 / LAND_COLUMNS;
  const tall = 1 + (Math.min(1.45, 1 / Math.cos(latitude * Math.PI / 180)) - 1) * split;
  const rise = step * tall;
  const toX = (column: number) => x + width / 2 + (column - camera.x) * step;
  const toY = (row: number) => y + height / 2 + (row - camera.y) * rise;
  const west = Math.floor(camera.x - camera.span / 2);
  const east = Math.ceil(camera.x + camera.span / 2);
  const north = Math.max(0, Math.floor(camera.y - height / rise / 2));
  const south = Math.min(LAND_ROWS, Math.ceil(camera.y + height / rise / 2));
  const big = step * DOT;
  const spread = (1 / SPLIT) * (DOT + (1 - DOT) * split);
  const small = (step / SPLIT) * DOT;
  const wrap = (column: number) => ((column % LAND_COLUMNS) + LAND_COLUMNS) % LAND_COLUMNS;

  const spots = new Map(litCells(cells).map((spot) => [spot.row * LAND_COLUMNS + spot.column, spot]));
  ctx.save();
  if (view.height) { ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip(); }
  for (let row = north; row < south; row += 1) for (let column = west; column < east; column += 1) {
    const at = wrap(column);
    const spot = spots.get(row * LAND_COLUMNS + at);
    const land = coarseLand(at, row);
    const left = toX(column + 0.5);
    const top = toY(row + 0.5);
    let alpha = 1;
    if (spot) {
      const shade = level(spot.order * 0.75, lit);
      ctx.fillStyle = colors.spot;
      // 远看时去过的地方只有一两个点，垫一层光晕才找得到；推近就不用了。
      if (split < 1) {
        const halo = step * (3.4 + spot.heat * 3);
        ctx.globalAlpha = shade * 0.22 * (1 - split);
        ctx.fillRect(left - halo / 2, top - halo / 2, halo, halo);
      }
      alpha = shade * (1 - split * 0.5 * (1 - spot.heat));
    } else ctx.fillStyle = colors.land;
    if (!split) {
      if (!land && !spot) continue;
      const side = spot ? step * (1 + spot.heat * 0.35) : big;
      ctx.globalAlpha = alpha;
      ctx.fillRect(left - side / 2, top - side / 2, side, side);
      continue;
    }
    for (let dy = 0; dy < SPLIT; dy += 1) for (let dx = 0; dx < SPLIT; dx += 1) {
      const real = fineLand(at * SPLIT + dx, row * SPLIT + dy) || (spot && !land);
      if (!real && !land) continue;
      ctx.globalAlpha = alpha * (real && (land || spot) ? 1 : real ? split : 1 - split);
      ctx.fillRect(left + (dx - 1) * step * spread - small / 2, top + (dy - 1) * rise * spread - small / 2, small, small);
    }
  }
  if (home && framed > 0) {
    // 取景角：从外面收拢到这一格。
    const centre = cellCentre(home);
    const loose = 1 + (1 - framed) * 0.5;
    const halfX = (CELL_DOTS / 2 + 0.5) * step * loose;
    const halfY = (CELL_DOTS / 2) * rise * loose + 0.5 * step;
    const [middle, centreY] = [toX(centre.x + Math.round((camera.x - centre.x) / LAND_COLUMNS) * LAND_COLUMNS), toY(centre.y)];
    const thick = small;
    const arm = step * 0.9;
    ctx.fillStyle = colors.spot;
    ctx.globalAlpha = framed;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cornerX = middle + sx * halfX;
      const cornerY = centreY + sy * halfY;
      ctx.fillRect(sx < 0 ? cornerX : cornerX - arm, sy < 0 ? cornerY : cornerY - thick, arm, thick);
      ctx.fillRect(sx < 0 ? cornerX : cornerX - thick, sy < 0 ? cornerY : cornerY - arm, thick, arm);
    }
  }
  ctx.restore();
  return height;
};

const SKY: Record<DayPart, string[]> = {
  dawn: ['#2b2350', '#6b3a6e', '#c9586b', '#f2955a', '#f9c97a'],
  morning: ['#2f74b8', '#4f97d2', '#7db9e2', '#b4d8ea', '#f3e2a4'],
  noon: ['#1767b0', '#2b84cb', '#4fa3df', '#7cc0ea', '#aedbf2'],
  evening: ['#3a2560', '#7c3468', '#c24c58', '#ec7c48', '#f7b45a'],
  night: ['#12123a', '#1c1d55', '#2a2c72', '#3d3d8c', '#5650a0'],
  midnight: ['#07081c', '#0d1030', '#141944', '#1c2456', '#28316a'],
};
const PART_ART: Record<DayPart, BitmapName> = { dawn: 'horizon', morning: 'sun', noon: 'sun', evening: 'horizon', night: 'moon', midnight: 'moon' };
export const BADGE_CELLS = 23;

/** 称号徽章：圆形，底是出门时段的天色，正中是那个特点的图案；从中心往外一格格点亮。 */
export const drawBadge = (ctx: Ctx, part: DayPart, trait: BitmapName | null, x: number, y: number, side: number, lit = 1) => {
  const cell = side / BADGE_CELLS;
  const gap = cell * 0.1;
  const middle = (BADGE_CELLS - 1) / 2;
  const bitmap = BITMAPS[trait ?? PART_ART[part]];
  const offset = (BADGE_CELLS - BITMAP_SIZE) / 2;
  const ink: BitmapInk = { '#': '#fff6e2', o: '#ffb347', '+': '#ffe27a' };
  ctx.save();
  for (let gy = 0; gy < BADGE_CELLS; gy += 1) for (let gx = 0; gx < BADGE_CELLS; gx += 1) {
    const reach = Math.hypot(gx - middle, gy - middle);
    if (reach > middle + 0.35) continue;
    const bit = bitmap[gy - offset]?.[gx - offset] ?? '.';
    const sky = SKY[part];
    const band = Math.min(sky.length - 1, Math.floor(gy / BADGE_CELLS * sky.length + (jitter(gx, gy) - 0.5) * 0.7));
    ctx.globalAlpha = level(reach / middle * 0.7 + jitter(gx, gy) * 0.3, lit);
    ctx.fillStyle = bit !== '.' ? ink[bit as keyof BitmapInk] : reach > middle - 0.75 ? '#fff6e2' : sky[Math.max(0, band)]!;
    ctx.fillRect(x + gx * cell + gap / 2, y + gy * cell + gap / 2, cell - gap, cell - gap);
  }
  ctx.restore();
};

/* 年度回顾的像素画法：大数字由很小的等宽字拼成，图案一格一格点亮。牌面、牌背和海报共用。
 * `lit` 是点亮的进度（0–1）：没点亮的格子留着淡淡的底，图形从一开始就看得见。 */
import { LAND_COLUMNS, LAND_ROWS, landDots, litCells } from './landDots';
import { BITMAP_SIZE, BITMAPS, DIGITS, type BitmapName } from './bitmaps';
import type { RecapCell } from '../../types/recap';
import type { DayPart } from './view';

type Ctx = CanvasRenderingContext2D;
export interface BitmapInk { '#': string; o: string; '+': string }

const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";
const UNLIT = 0.16;
/** 每格固定的先后（0–1），看着是随机的，每次都一样。 */
const jitter = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const level = (at: number, lit: number) => (lit >= 1 ? 1 : UNLIT + (1 - UNLIT) * Math.min(1, Math.max(0, (lit * 1.25 - at) / 0.25)));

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

/** 一格一格的图案，左上角在 (x, y)。 */
export const drawBitmap = (ctx: Ctx, name: BitmapName, x: number, y: number, cell: number, ink: BitmapInk, lit = 1) => {
  const gap = Math.max(0.6, cell * 0.12);
  ctx.save();
  BITMAPS[name].forEach((row, gy) => [...row].forEach((bit, gx) => {
    if (bit === '.') return;
    ctx.globalAlpha = level(gy / BITMAP_SIZE * 0.6 + jitter(gx, gy) * 0.4, lit);
    ctx.fillStyle = ink[bit as keyof BitmapInk];
    ctx.fillRect(x + gx * cell + gap / 2, y + gy * cell + gap / 2, cell - gap, cell - gap);
  }));
  ctx.restore();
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

/** 点阵世界地图。陆地细到约 1.5°；去过的地方仍是后端给的 3° 粗格，看不出具体位置。 */
export const drawMap = (ctx: Ctx, cells: readonly RecapCell[], x: number, y: number, width: number, colors: { land: string; spot: string }, lit = 1) => {
  const step = width / LAND_COLUMNS;
  const size = step * 0.72;
  const box = (column: number, row: number, side: number) => ctx.fillRect(x + (column + 0.5) * step - side / 2, y + (row + 0.5) * step - side / 2, side, side);
  ctx.save();
  ctx.fillStyle = colors.land;
  for (const [column, row] of landDots()) box(column, row, size);
  ctx.fillStyle = colors.spot;
  for (const { column, row, heat, order } of litCells(cells)) {
    const shade = level(order * 0.75, lit);
    ctx.globalAlpha = shade * 0.22;
    box(column, row, step * (3.4 + heat * 3));
    ctx.globalAlpha = shade;
    box(column, row, step * (1 + heat * 0.35));
  }
  ctx.restore();
  return LAND_ROWS * step;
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

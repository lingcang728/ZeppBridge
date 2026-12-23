/* 点阵世界地图，两档：远看 1.5° 一点，推近后一点裂成 3×3 个 0.5° 的点。
 * 陆地的形状来自 landMask.ts；去过的地方仍是后端给的约 3° 粗格，点再细也看不出具体位置。 */
import type { RecapCell } from '../../types/recap';
import { MASK_COLUMNS, MASK_ROWS, MASK_RUNS } from './landMask';

/** 一个粗点等于几个细点（一边）。 */
export const SPLIT = 3;
export const LAND_COLUMNS = MASK_COLUMNS / SPLIT;
export const LAND_ROWS = MASK_ROWS / SPLIT;
/** 图的上沿对应后端粗格的第几行（后端从 90°N 数，见 storage/recap.rs 的 MAP_CELL_DEGREES）。 */
const FIRST_ROW = 3;
/** 后端一格（3°）等于几个粗点（一边）。 */
export const CELL_DOTS = 2;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const fine = new Uint8Array(MASK_COLUMNS * MASK_ROWS);
let at = 0;
let run = 0;
let land = 0;
for (const char of MASK_RUNS) {
  const group = ALPHABET.indexOf(char);
  run = run * 32 + (group & 31);
  if (group & 32) continue;
  if (land) fine.fill(1, at, at + run);
  at += run;
  run = 0;
  land = 1 - land;
}
const coarse = new Uint8Array(LAND_COLUMNS * LAND_ROWS);
for (let y = 0; y < LAND_ROWS; y += 1) for (let x = 0; x < LAND_COLUMNS; x += 1) {
  let sum = 0;
  for (let i = 0; i < SPLIT * SPLIT; i += 1) sum += fine[(y * SPLIT + Math.floor(i / SPLIT)) * MASK_COLUMNS + x * SPLIT + i % SPLIT]!;
  coarse[y * LAND_COLUMNS + x] = sum >= 4 ? 1 : 0;
}

/** 细点是不是陆地；列可以越过 180° 接着数。 */
export const fineLand = (column: number, row: number) => row >= 0 && row < MASK_ROWS && fine[row * MASK_COLUMNS + (column + MASK_COLUMNS) % MASK_COLUMNS] === 1;
export const coarseLand = (column: number, row: number) => row >= 0 && row < LAND_ROWS && coarse[row * LAND_COLUMNS + (column + LAND_COLUMNS) % LAND_COLUMNS] === 1;

/** 去过的粗格摊到粗点上：只亮落在陆地上的那几个，小岛一个陆地点都没有就四个全亮。`heat` 是去得多不多，`order` 是点亮的先后（从西到东）。 */
export const litCells = (cells: readonly RecapCell[]) => {
  const most = Math.max(1, ...cells.map((cell) => cell.count));
  const ranked = [...cells].sort((a, b) => a.column - b.column);
  return ranked.flatMap((cell, index) => {
    const row = (cell.row - FIRST_ROW) * CELL_DOTS;
    const four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => ({ column: cell.column * CELL_DOTS + dx!, row: row + dy! }));
    const onLand = four.filter((spot) => coarseLand(spot.column, spot.row));
    return (onLand.length ? onLand : four).map((spot) => ({ ...spot, heat: Math.log1p(cell.count) / Math.log1p(most), order: index / ranked.length }));
  });
};

/** 后端一格的中心，单位是粗点。 */
export const cellCentre = (cell: RecapCell) => ({ x: (cell.column + 0.5) * CELL_DOTS, y: (cell.row - FIRST_ROW + 0.5) * CELL_DOTS });

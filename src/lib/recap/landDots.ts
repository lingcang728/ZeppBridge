/* 点阵世界地图：底稿 3° 一格，北纬 80° 到南纬 58°，每行 120 格写成 30 位十六进制（最左一位是 180°W）；
 * 画的时候按邻格把海岸线的台阶削平，放细一倍（约 1.5°）。
 * 大陆轮廓是手写的粗略多边形栅格化来的，只为认得出形状，不是地图数据。 */
import type { RecapCell } from '../../types/recap';

const COARSE_COLUMNS = 120;
export const LAND_COLUMNS = COARSE_COLUMNS * 2;
/** 第一行对应后端粗格的第几行（后端从 90°N 数，见 storage/recap.rs 的 MAP_CELL_DEGREES）。 */
const FIRST_ROW = 3;

const ROWS = [
  '000001fffffffc0000000000000000',
  '000007ffc0fff8000000001f800000',
  '00000180e07ff80000000ffff83000',
  '07fff7cf383ff0003e00ffffffffff',
  '0fffffff1e3f8400ff3fffffffffff',
  '07fffffe0e1e0603fffffffffffffe',
  '07fffff838040003dffffffffffffc',
  '0183fffe3e000021dfffffffffe0c0',
  '0000ffffbf800053ffffffffffc0c0',
  '00007fffff80003ffffffffffff000',
  '00003ffffc00001ffffffffffff000',
  '00003ffffe00001ffdffffffffc000',
  '00003ffff8000078f873ffffff1000',
  '00001ffff000007057fbfffffe2000',
  '00001fffe000007e07fffffff26000',
  '00000fffc000007f00fffffff0c000',
  '000007ff800000fffffffffff80000',
  '000003f0800001fffffbfffff00000',
  '000000f0000001ffffff3fffe00000',
  '00000070e00001ffffff0fffc00000',
  '0000003e080003fffffe0f1f080000',
  '00000007000003fffff80e0f080000',
  '00000001000001fffff0060f0c0000',
  '000000009f0001fffff806090c0000',
  '000000003fc000fffff00004000000',
  '000000003fe00001fff0000c700000',
  '000000007ff00001ffe00004e80000',
  '000000007ffc0001ffc0000660e000',
  '000000007fff0000ff800000007800',
  '000000007fff0000ff800000003c00',
  '000000003fff0000ff800000008000',
  '000000001ffe0000ff98000001d000',
  '000000000ffe0000ff98000007f800',
  '000000000ffe0000ff3000001ff800',
  '000000000ffc0000ff1000003ffe00',
  '000000000ff000007e0000003ffe00',
  '000000000fe000007c0000003ffe00',
  '000000000fe000003c0000003ffe00',
  '000000000f80000000000000003c00',
  '000000001f80000000000000000802',
  '000000001e00000000000000000004',
  '000000001c00000000000000000008',
  '000000001c00000000000000000000',
  '000000001800000000000000000000',
  '000000000c00000000000000000000',
  '000000000000000000000000000000',
];
export const LAND_ROWS = ROWS.length * 2;

const coarse = ROWS.map((row) => [...row].flatMap((digit) => { const bits = Number.parseInt(digit, 16); return [8, 4, 2, 1].map((bit) => (bits & bit ? 1 : 0)); }));
const at = (y: number, x: number) => coarse[y]?.[(x + COARSE_COLUMNS) % COARSE_COLUMNS] ?? 0;
/** 一格分成四格：两条邻边一样、对边不一样的角跟着邻边走（Scale2x）。 */
const fine = Array.from({ length: LAND_ROWS }, () => new Uint8Array(LAND_COLUMNS));
coarse.forEach((row, y) => row.forEach((self, x) => {
  const [up, right, left, down] = [at(y - 1, x), at(y, x + 1), at(y, x - 1), at(y + 1, x)];
  fine[y * 2]![x * 2] = left === up && left !== down && up !== right ? up : self;
  fine[y * 2]![x * 2 + 1] = up === right && up !== left && right !== down ? right : self;
  fine[y * 2 + 1]![x * 2] = down === left && down !== right && left !== up ? left : self;
  fine[y * 2 + 1]![x * 2 + 1] = right === down && right !== up && down !== left ? right : self;
}));
const dots = fine.flatMap((row, y) => [...row].flatMap((land, x): [number, number][] => (land ? [[x, y]] : [])));
/** 陆地格子的 `[列, 行]`。 */
export const landDots = (): readonly [number, number][] => dots;

/** 去过的粗格摊到细格上：只亮落在陆地上的那几个，小岛一个陆地格都没有就四个全亮。`heat` 是去得多不多，`order` 是点亮的先后。 */
export const litCells = (cells: readonly RecapCell[]) => {
  const most = Math.max(1, ...cells.map((cell) => cell.count));
  const ranked = [...cells].sort((a, b) => a.column - b.column);
  return ranked.flatMap((cell, index) => {
    const row = (cell.row - FIRST_ROW) * 2;
    const four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => ({ column: cell.column * 2 + dx!, row: row + dy! }));
    const onLand = four.filter((spot) => fine[spot.row]?.[spot.column]);
    return (onLand.length ? onLand : four).map((spot) => ({ ...spot, heat: Math.log1p(cell.count) / Math.log1p(most), order: index / ranked.length }));
  });
};

/* 点阵世界地图：3° 一格，北纬 80° 到南纬 58°，每行 120 格写成 30 位十六进制（最左一位是 180°W）。
 * 大陆轮廓是手写的粗略多边形栅格化来的，只为认得出形状，不是地图数据。 */
export const LAND_COLUMNS = 120;
/** 第一行对应后端粗格的第几行（后端从 90°N 数，见 storage/recap.rs 的 MAP_CELL_DEGREES）。 */
export const LAND_FIRST_ROW = 3;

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
export const LAND_ROWS = ROWS.length;

/** 陆地格子的 `[列, 行]`（行从这张图的第一行数）。 */
export const landDots = (): [number, number][] => ROWS.flatMap((row, y) => (
  [...row].flatMap((digit, index) => {
    const bits = Number.parseInt(digit, 16);
    return [0, 1, 2, 3].filter((bit) => bits & (8 >> bit)).map((bit): [number, number] => [index * 4 + bit, y]);
  })
));

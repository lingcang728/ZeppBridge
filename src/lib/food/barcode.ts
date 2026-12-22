/**
 * 从照片里读商品条码（EAN-13 / UPC-A / EAN-8）。
 *
 * 系统自带的 `BarcodeDetector` 在 Windows 上没有，读的又只有一维商品码，所以自己扫：横着、竖着各取几十行，
 * 每行按明暗切成条，找起始符，按条宽认数字，校验位对了、同一个号至少在两行里读到才算。全程在本机。
 */

/** 位数和校验位都要对（EAN-8、UPC-A、EAN-13、GTIN-14）。和后端 `valid_barcode` 同一条规则。 */
export const validBarcode = (code: string): boolean => {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 ? 1 : 3), 0);
  return (10 - sum % 10) % 10 === check;
};

/** 左侧奇校验（L 码）每个数字的四段宽度；R 码同宽度、黑白相反，G 码是倒过来的。 */
const WIDTHS = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map((w) => [...w].map(Number));
/** EAN-13 第一位藏在左边六个数字用的是 L 还是 G 里。 */
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export interface Luma { width: number; height: number; data: Uint8Array | Uint8ClampedArray | Float32Array }

/** 一行亮度切成黑白相间的条宽，第一段是白的。阈值取附近最亮和最暗的中点，光照不匀也分得开。 */
const runsOf = (line: Float32Array): number[] => {
  const n = line.length;
  const reach = Math.max(12, Math.round(n / 24));
  const runs: number[] = [];
  let black = false, start = 0, previous = 255, previousMid = 128;
  for (let x = 0; x < n; x++) {
    let low = 255, high = 0;
    for (let i = Math.max(0, x - reach); i <= Math.min(n - 1, x + reach); i++) {
      if (line[i]! < low) low = line[i]!;
      if (line[i]! > high) high = line[i]!;
    }
    // 这一段几乎一个颜色：没有条码，当白的。
    const mid = high - low < 24 ? -1 : (high + low) / 2;
    const now = line[x]! < mid;
    if (now !== black) {
      // 过线的位置按两个像素之间的比例算，窄条才不会差出半个像素。
      const a = previous - previousMid, b = line[x]! - mid;
      const edge = a === b || mid < 0 || previousMid < 0 ? x : x - Math.min(1, Math.max(0, b / (b - a)));
      runs.push(edge - start);
      start = edge;
      black = now;
    }
    previous = line[x]!;
    previousMid = mid;
  }
  runs.push(n - start);
  return runs;
};

/** 四段条宽最像哪个数字；`reversed` 是 G 码。差太多算认不出。 */
const digitAt = (runs: number[], at: number, withG: boolean): { digit: number; g: boolean } | null => {
  const total = runs[at]! + runs[at + 1]! + runs[at + 2]! + runs[at + 3]!;
  let best = 1.1, found: { digit: number; g: boolean } | null = null;
  for (let digit = 0; digit < 10; digit++) {
    for (const g of withG ? [false, true] : [false]) {
      let error = 0;
      for (let i = 0; i < 4; i++) error += Math.abs(runs[at + i]! / total * 7 - WIDTHS[digit]![g ? 3 - i : i]!);
      if (error < best) { best = error; found = { digit, g }; }
    }
  }
  return found;
};

const evenRuns = (runs: number[], at: number, count: number, module: number): boolean => {
  for (let i = at; i < at + count; i++) if (!(runs[i]! > module * 0.4 && runs[i]! < module * 1.9)) return false;
  return true;
};

const decodeFrom = (runs: number[], start: number, half: 4 | 6): string | null => {
  const need = 3 + half * 4 + 5 + half * 4 + 3;
  if (start + need > runs.length) return null;
  const modules = 3 + half * 7 + 5 + half * 7 + 3;
  let width = 0;
  for (let i = start; i < start + need; i++) width += runs[i]!;
  const module = width / modules;
  const middle = start + 3 + half * 4;
  if (!evenRuns(runs, start, 3, module) || !evenRuns(runs, middle, 5, module) || !evenRuns(runs, start + need - 3, 3, module)) return null;
  // 静区：条码两边要有一截白的。
  if (runs[start - 1]! < module * 4 || (runs[start + need] ?? 0) < module * 4) return null;
  let digits = '', parity = '';
  for (let i = 0; i < half * 2; i++) {
    const at = i < half ? start + 3 + i * 4 : middle + 5 + (i - half) * 4;
    const read = digitAt(runs, at, half === 6 && i < half);
    if (!read) return null;
    digits += read.digit;
    if (i < half) parity += read.g ? 'G' : 'L';
  }
  const lead = half === 4 ? '' : PARITY.indexOf(parity);
  if (lead === -1) return null;
  const code = `${lead}${digits}`;
  return validBarcode(code) ? code : null;
};

const decodeLine = (line: Float32Array): string | null => {
  const forward = runsOf(line);
  // 倒着拍的：把条宽反过来再读一遍。第一段必须是白的，不够就补一段零宽。
  const backward = [...forward].reverse();
  if (forward.length % 2 === 0) backward.unshift(0);
  for (const runs of [forward, backward]) {
    for (let start = 1; start + 42 < runs.length; start += 2) {
      const code = decodeFrom(runs, start, 6) ?? decodeFrom(runs, start, 4);
      if (code) return code;
    }
  }
  return null;
};

export const decodeBarcode = (image: Luma): string | null => {
  const { width, height, data } = image;
  const votes = new Map<string, number>();
  const scan = (length: number, across: number, read: (along: number, line: number) => number): string | null => {
    const lines = Math.min(48, across);
    for (let i = 0; i < lines; i++) {
      // 从中间往两边找：条码多半在画面中间。
      const step = Math.floor((i + 1) / 2) * (i % 2 ? 1 : -1);
      const at = Math.min(across - 1, Math.max(0, Math.round(across / 2 + step * across / lines)));
      const line = new Float32Array(length);
      for (let x = 0; x < length; x++) line[x] = read(x, at);
      const code = decodeLine(line);
      if (!code) continue;
      const seen = (votes.get(code) ?? 0) + 1;
      if (seen >= 2) return code;
      votes.set(code, seen);
    }
    return null;
  };
  return scan(width, height, (x, y) => data[y * width + x]!) ?? scan(height, width, (y, x) => data[y * width + x]!);
};

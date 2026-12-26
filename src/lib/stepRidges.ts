/**
 * 步数的山：一段日子是一道山脊，最近的在最前面，越早越远。全部由细圆点堆成，一颗点的高度是固定的步数（dotSteps）。
 *   - 每小时步数：横着是一天里的小时，一小时走满 SNOW 步的山头才有雪；
 *   - 今日步数：横着是一周七天，一天一座峰，走到目标的那天才有雪（给了 target 就是这一种）。
 *
 * 点哪一段，绿色就从现在的位置一层层走到那一层；挡在它前面的山变透，只留一道淡淡的山脊。
 * 圆点先算在一张一格一像素的小图上，再放大、用圆点花纹裁出来，所以每帧不必画上万个圆。
 * 动画停了就不再要帧。
 */
import { lessMotion } from './motion/lessMotion';

export interface Ridge { key: string; cells: Array<number | null>; }
export interface RidgeScene {
  setRidges: (ridges: Ridge[]) => void;
  pick: (layer: number) => void;
  point: (hour: number | null) => void;
  resize: (columns: number, rows: number) => void;
  dispose: () => void;
}
export interface RidgeOptions { /** 每天的步数目标：给了就是一天一座峰。 */ target?: number; /** 后一层比前一层高出几颗点。 */ lift?: number; }

/** 一颗点占的边长（px）。 */
export const DOT = 5;
const MAX_ROWS = 100;
const SNOW = 1000;
const LIFT = 3.5;
const MAX_LIFT = 14;
const TEXTURE = 640;

/** 一颗点代表几步：最高的那一小时刚好放得下，只取好记的整数。 */
export const dotSteps = (peak: number, room: number): number =>
  [25, 30, 40, 50, 60, 75, 100, 125, 150, 175, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000].find((size) => peak / size <= room) ?? Math.ceil(peak / room / 500) * 500;

type Rgb = readonly [number, number, number];
interface Skin { front: Rgb[]; far: Array<[Rgb, Rgb]>; snow: Rgb; shade: Rgb; base: Rgb; ice: Rgb | null; fog: number; }
const SKINS: Record<'dark' | 'light', Skin> = {
  dark: {
    front: [[37, 64, 26], [70, 112, 42], [118, 165, 58], [169, 212, 95]],
    far: [[[84, 107, 120], [132, 160, 174]], [[70, 90, 102], [111, 136, 149]], [[59, 76, 87], [92, 115, 128]], [[51, 66, 76], [76, 96, 108]], [[44, 57, 66], [64, 81, 92]]],
    snow: [242, 249, 228], shade: [143, 166, 176], base: [21, 25, 30], ice: null, fog: 0.6,
  },
  light: {
    front: [[47, 87, 22], [75, 127, 31], [116, 168, 54], [163, 207, 94]],
    far: [[[92, 118, 131], [123, 147, 160]], [[111, 136, 148], [139, 161, 171]], [[129, 152, 163], [155, 176, 185]], [[147, 168, 178], [171, 189, 197]], [[163, 182, 190], [184, 200, 206]]],
    // 白雪画在白卡片上看不见，底下垫一层冰蓝。
    snow: [255, 255, 255], shade: [205, 220, 228], base: [250, 250, 248], ice: [158, 184, 198], fog: 0.42,
  },
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x: number, y: number) => {
  const i = Math.floor(x); const j = Math.floor(y); const u = x - i; const v = y - j;
  const a = u * u * (3 - 2 * u); const b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b);
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((value) => (value + 0.5) / 16 - 0.5);

/** 岩面纹理（斜着往下的沟）和山棱的折线，各层错开取同一张；整个应用只算一次。 */
let rockCache: Float32Array | null = null;
const rockFace = (): Float32Array => {
  if (rockCache) return rockCache;
  const out = new Float32Array(TEXTURE * MAX_ROWS);
  for (let d = 0; d < MAX_ROWS; d += 1) for (let c = 0; c < TEXTURE; c += 1) {
    const warp = (noise(c / 9, d / 8) - 0.5) * 6;
    out[d * TEXTURE + c] = 0.65 - 3 * Math.abs(noise((c + warp) / 4.4, d / 11) - 0.5) + (noise(c / 2.2, d / 2.6) - 0.5) * 0.35;
  }
  rockCache = out;
  return out;
};
/** 山棱往两边折多远；一天一座峰时山窄，折得太远会把背光面画到向光面里。 */
const crease = (layer: number, depth: number, most: number) => (noise(depth / 3.4, layer * 13 + 5) - 0.5) * Math.min(most, depth * 0.8);

/**
 * 一段日子的山脊，单位是几颗点高。每个整点正中的高度就是那一小时的步数；峰是尖的、谷是缓的，
 * 碎岩只加在两个整点之间，不改整点上的数。`days`：一天一座峰，两天之间落一道山谷，不连成一片。
 */
export const ridgeLine = (cells: Array<number | null>, columns: number, size: number, seed: number, days = false): Float32Array => {
  const values = cells.map((cell) => cell ?? 0);
  const out = new Float32Array(columns);
  if (!values.some((value) => value > 0)) return out;
  const wide = columns / values.length;
  const dip = (a: number, b: number) => Math.max(size, Math.min(a, b) * 0.42);
  const xs = [0]; const ys = [days ? dip(values[0]!, values[0]!) : size * 0.8];
  values.forEach((value, i) => {
    xs.push(wide * (i + 0.5)); ys.push(value);
    if (days && i < values.length - 1) { xs.push(wide * (i + 1)); ys.push(dip(value, values[i + 1]!)); }
  });
  xs.push(columns); ys.push(days ? dip(values.at(-1)!, values.at(-1)!) : size * 0.6);
  const top = (i: number) => (i === 0 || ys[i]! > ys[i - 1]!) && (i === ys.length - 1 || ys[i]! >= ys[i + 1]!);
  let i = 0;
  for (let c = 0; c < columns; c += 1) {
    const x = c + 0.5;
    while (i < xs.length - 2 && x > xs[i + 1]!) i += 1;
    const u = clamp((x - xs[i]!) / (xs[i + 1]! - xs[i]!));
    const a = ys[i]!; const b = ys[i + 1]!;
    const height = b >= a ? a + (b - a) * (top(i + 1) ? u ** 1.45 : u) : b + (a - b) * (top(i) ? (1 - u) ** 1.45 : 1 - u);
    const rough = (noise(c / 6, seed) - 0.5) * 0.2 + (noise(c / 2.3, seed + 40) - 0.5) * 0.1;
    out[c] = Math.max(1, (height / size) * (1 + rough * Math.min(1, 4 * u * (1 - u))));
  }
  return out;
};

/** 平时写上步数的山头：最高的三个，彼此至少隔开两小时。 */
export const summits = (cells: Array<number | null>): number[] => {
  const v = cells.map((cell) => cell ?? 0);
  const got: number[] = [];
  for (const i of v.map((_, index) => index).sort((a, b) => v[b]! - v[a]!)) {
    if (got.length === 3) break;
    if (v[i]! > 0 && v[i]! >= (v[i - 1] ?? 0) && v[i]! >= (v[i + 1] ?? 0) && got.every((j) => Math.abs(i - j) > 2)) got.push(i);
  }
  return got.sort((a, b) => a - b);
};

const seedOf = (key: string) => [...key].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 997, 7);

/**
 * `tags` 是四个写数的标签：前三个跟着山头，第四个跟着指针指的那一小时。位置每帧变，直接写到元素上，不走响应式。
 */
export const createRidgeScene = (canvas: HTMLCanvasElement, tags: HTMLElement[], format: (steps: number) => string, options: RidgeOptions = {}): RidgeScene => {
  const view = canvas.getContext('2d')!;
  const small = document.createElement('canvas');
  const pen = small.getContext('2d')!;
  const big = document.createElement('canvas');
  const stage = big.getContext('2d')!;
  const zoom = Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio || 1)));
  const dots = [2.36, 1.95].map((radius) => {
    const tile = document.createElement('canvas');
    tile.width = tile.height = DOT * zoom;
    const ink = tile.getContext('2d')!;
    ink.arc(tile.width / 2, tile.width / 2, radius * zoom, 0, Math.PI * 2);
    ink.fill();
    return stage.createPattern(tile, 'repeat')!;
  });
  const rock = rockFace();
  const labels = tags.map((el) => ({ el, x: 0, y: 0, on: false }));
  let columns = 0;
  let rows = 0;
  const rise = options.lift ?? LIFT;
  let ridges: Ridge[] = [];
  let size = 50;
  let goal: Float32Array[] = [];
  let now: Float32Array[] = [];
  let slope: Float32Array[] = [];
  /** 每一列从第几颗点起是雪。 */
  let snowline: Float32Array[] = [];
  let lit = new Float32Array(0);
  let near!: ImageData; let far!: ImageData; let under!: ImageData;
  let lift = rise;
  let layer = 0; let pos = 0; let hour: number | null = null;
  let raf = 0; let last = 0;

  const targetLift = () => Math.min(rise, MAX_LIFT / Math.max(1, ridges.length - 1));
  const skin = () => SKINS[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];

  /** 山坡朝左还是朝右：朝左受光，朝右背光。 */
  const tilt = () => {
    const sum = new Float32Array(columns + 1);
    now.forEach((heights, l) => {
      for (let c = 0; c < columns; c += 1) sum[c + 1] = sum[c]! + heights[c]!;
      const mean = (a: number, b: number) => { const from = Math.max(0, a); const to = Math.min(columns, b); return (sum[to]! - sum[from]!) / (to - from); };
      for (let c = 0; c < columns; c += 1) slope[l]![c] = Math.max(-1, Math.min(1, (mean(c, c + 5) - mean(c - 4, c + 1)) / 2.4));
    });
  };

  const draw = () => {
    if (!columns) return;
    const s = skin();
    const count = now.length;
    const A = near.data; const B = far.data; const I = under.data;
    A.fill(0); B.fill(0); I.fill(0);
    const weight = now.map((_, l) => clamp(1 - Math.abs(pos - l)));
    const tones = now.map((_, l) => s.far[Math.min(4, ridges.length > 5 ? Math.round((l / (ridges.length - 1)) * 4) : l)]!);
    const creases = now.map((_, l) => Array.from({ length: rows + 1 }, (_unused, d) => crease(l, d, options.target === undefined ? 10 : 4)));
    const tops = new Float32Array(count);
    const green = new Float32Array(count);
    for (let c = 0; c < columns; c += 1) {
      let high = 0;
      for (let l = 0; l < count; l += 1) {
        const h = now[l]![c]!;
        tops[l] = h < 0.05 ? 0 : h + l * lift * Math.min(1, h / 6 + 0.5) * Math.min(1, h);
        if (tops[l]! > high) high = tops[l]!;
      }
      const side = clamp(Math.min(c + 1, columns - c) / 16);
      const dim = 1 - lit[c]!;
      for (let r = 0; r < high && r < rows; r += 1) {
        // 选中的山从自己的山脚长起，脚下露出前面的灰山。
        let all = 0;
        for (let l = 0; l < count; l += 1) {
          green[l] = tops[l]! > r ? weight[l]! * (l ? clamp((r - l * lift + 5) / 9) : 1) : 0;
          all += green[l]!;
        }
        const dither = BAYER[(r & 3) * 4 + (c & 3)]!;
        let left = 1; let R = 0; let G = 0; let Bl = 0; let alpha = 0; let cold = 0; let before = 0; let behind = all;
        for (let l = 0; l < count && left > 0.02; l += 1) {
          const top = tops[l]!;
          if (top <= r) continue;
          const own = green[l]!;
          behind -= own;
          const d = Math.min(rows - 1, Math.floor(top - r));
          const face = slope[l]![Math.min(columns - 1, Math.max(0, Math.round(c + creases[l]![d]!)))]!;
          const grain = rock[d * TEXTURE + ((c + l * 53) % TEXTURE)]!;
          const light = 0.5 + face * 0.34 + grain * 0.24;
          const edge = d < 1;
          const tone = tones[l]![light + dither * 0.35 > 0.5 ? 1 : 0];
          const deep = clamp((d + 2) / Math.max(9, top - before + 3));
          before = top;
          let red = tone[0]; let grn = tone[1]; let blu = tone[2];
          let a = (1 - deep * deep * s.fog) * side;
          let snow = false;
          if (own > 0) {
            snow = r - l * lift >= snowline[l]![c]! + grain * 1.4;
            const q = snow
              ? (face + grain * 0.7 + dither * 0.5 < -0.25 ? s.shade : s.snow)
              : s.front[Math.max(0, Math.min(3, Math.floor((light + (edge ? 0.18 : 0)) * 4 + dither * 0.9)))]!;
            red = mix(red, mix(q[0], s.base[0], dim), own);
            grn = mix(grn, mix(q[1], s.base[1], dim), own);
            blu = mix(blu, mix(q[2], s.base[2], dim), own);
            a = mix(a, 1, own);
          }
          const solid = 1 - clamp(behind) * (edge ? 0.35 : 0.78);
          const k = left * solid;
          R += red * k * a; G += grn * k * a; Bl += blu * k * a; alpha += k * a;
          if (snow) cold += k * own;
          left *= 1 - solid;
        }
        if (alpha < 0.01) continue;
        const o = ((rows - 1 - r) * columns + c) * 4;
        const share = clamp(all);
        A[o] = B[o] = R / alpha; A[o + 1] = B[o + 1] = G / alpha; A[o + 2] = B[o + 2] = Bl / alpha;
        A[o + 3] = 255 * alpha * share; B[o + 3] = 255 * alpha * (1 - share);
        if (s.ice && cold) { I[o] = s.ice[0]; I[o + 1] = s.ice[1]; I[o + 2] = s.ice[2]; I[o + 3] = 255 * cold * mix(0.45, 1, lit[c]!); }
      }
    }
    const { width, height } = canvas;
    view.clearRect(0, 0, width, height);
    const lay = (sheet: ImageData, pattern: CanvasPattern | null) => {
      pen.putImageData(sheet, 0, 0);
      stage.imageSmoothingEnabled = false;
      stage.globalCompositeOperation = 'copy';
      stage.drawImage(small, 0, 0, width, height);
      if (pattern) { stage.globalCompositeOperation = 'destination-in'; stage.fillStyle = pattern; stage.fillRect(0, 0, width, height); }
      view.drawImage(big, 0, 0);
    };
    lay(far, dots[1]!);
    if (s.ice) lay(under, null);
    lay(near, dots[0]!);
  };

  /** 标签往该在的地方靠，返回还差多少。 */
  const place = (ease: number): number => {
    const cells = ridges[layer]?.cells ?? [];
    const tips = hour === null ? summits(cells) : [];
    let rest = 0;
    labels.forEach((label, k) => {
      const at = k < 3 ? tips[k] : hour ?? undefined;
      const value = at === undefined ? null : cells[at] ?? null;
      if (at === undefined || value === null || !now[layer]) { label.on = false; label.el.classList.remove('show'); return; }
      const column = Math.min(columns - 1, Math.floor((columns / cells.length) * (at + 0.5)));
      const x = (columns / cells.length) * (at + 0.5) * DOT;
      const y = (rows - Math.min(rows, Math.ceil(now[layer]![column]! + layer * lift))) * DOT;
      if (!label.on) { label.x = x; label.y = y; label.on = true; }
      label.x += (x - label.x) * ease;
      label.y += (y - label.y) * ease;
      rest = Math.max(rest, Math.abs(x - label.x), Math.abs(y - label.y));
      label.el.style.transform = `translate(${label.x.toFixed(2)}px, ${label.y.toFixed(2)}px)`;
      const text = format(value);
      const word = label.el.firstElementChild!;
      if (word.textContent !== text) word.textContent = text;
      label.el.classList.add('show');
    });
    return rest;
  };

  /** 走一步；`dt` 给无穷大就是直接到位。返回还要不要下一帧。 */
  const step = (dt: number): boolean => {
    const grow = 1 - Math.exp(-dt / 110);
    const quick = 1 - Math.exp(-dt / 70);
    let grown = 0;
    let glow = 0;
    const toLift = targetLift();
    grown = Math.abs(toLift - lift);
    lift += (toLift - lift) * grow;
    now.forEach((heights, l) => {
      const to = goal[l]!;
      for (let c = 0; c < columns; c += 1) { const gap = to[c]! - heights[c]!; heights[c]! += gap * grow; if (Math.abs(gap) > grown) grown = Math.abs(gap); }
    });
    if (grown <= 0.05 && now.length > ridges.length) { now.length = goal.length = slope.length = ridges.length; }
    if (grown > 0.001) tilt();
    const hours = ridges[0]?.cells.length ?? 1;
    for (let c = 0; c < columns; c += 1) {
      const gap = (hour === null || Math.floor(((c + 0.5) / columns) * hours) === hour ? 1 : 0.5) - lit[c]!;
      lit[c]! += gap * quick;
      if (Math.abs(gap) > glow) glow = Math.abs(gap);
    }
    const reach = dt * 0.0085;
    pos += Math.max(-reach, Math.min(reach, (layer - pos) * (1 - Math.exp(-dt / 150))));
    if (Math.abs(layer - pos) < 0.004) pos = layer;
    const tagGap = place(quick);
    draw();
    return grown > 0.05 || glow > 0.012 || tagGap > 0.1 || pos !== layer;
  };
  const frame = (time: number) => {
    const dt = last ? Math.min(40, time - last) : 16;
    last = time;
    raf = step(dt) ? requestAnimationFrame(frame) : 0;
  };
  const wake = () => {
    if (!columns) return;
    if (lessMotion()) { step(Infinity); return; }
    if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  };
  const reshape = () => {
    if (!columns) return;
    size = dotSteps(Math.max(0, ...ridges.flatMap((ridge) => ridge.cells.map((cell) => cell ?? 0))), rows - Math.min(MAX_LIFT, rise * Math.max(0, ridges.length - 1)) - 2);
    goal = ridges.map((ridge) => ridgeLine(ridge.cells, columns, size, seedOf(ridge.key), options.target !== undefined));
    snowline = ridges.map((ridge, l) => Float32Array.from({ length: columns }, (_, c) => {
      // 雪从一千步起；山特别高时只盖山顶那一截，不把整座山刷白。
      if (options.target === undefined) return Math.max(SNOW / size, goal[l]![c]! * 0.6);
      const day = ridge.cells[Math.min(ridge.cells.length - 1, Math.floor((c / columns) * ridge.cells.length))] ?? 0;
      return day >= options.target ? (day / size) * 0.7 : Infinity;
    }));
    // 换到更短的范围时，多出来的几座先沉下去，沉完再拿掉（见 step）。
    while (goal.length < now.length) { goal.push(new Float32Array(columns)); snowline.push(new Float32Array(columns).fill(Infinity)); }
    now = goal.map((_, l) => now[l] ?? new Float32Array(columns));
    slope = goal.map((_, l) => slope[l] ?? new Float32Array(columns));
  };

  const themed = new MutationObserver(() => draw());
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  return {
    setRidges: (next) => { ridges = next; layer = Math.min(layer, Math.max(0, next.length - 1)); reshape(); wake(); },
    pick: (next) => { layer = next; wake(); },
    point: (next) => { hour = next; wake(); },
    resize: (next, tall) => {
      const high = Math.min(MAX_ROWS, tall);
      if ((next === columns && high === rows) || next < 1 || high < 12) return;
      const first = columns === 0;
      columns = next;
      rows = high;
      small.width = columns; small.height = rows;
      canvas.width = big.width = columns * DOT * zoom;
      canvas.height = big.height = rows * DOT * zoom;
      near = pen.createImageData(columns, rows);
      far = pen.createImageData(columns, rows);
      under = pen.createImageData(columns, rows);
      lit = new Float32Array(columns).fill(1);
      now = []; slope = [];
      reshape();
      if (first) { lift = targetLift(); pos = layer; wake(); return; }
      // 窗口变宽变窄：直接按新宽度画好，不重新长一遍。
      now = goal.map((line) => line.slice());
      tilt();
      step(Infinity);
    },
    dispose: () => { cancelAnimationFrame(raf); themed.disconnect(); },
  };
};

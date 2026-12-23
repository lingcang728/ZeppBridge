/* 练得最多的几项各有一幅像素画，都只用一招：一条线从起点走到你到的地方，经过的东西跟着亮。
 * 跑步 = 一路上的城市；骑行 = 四条河；游泳 = 潜到海底再回来；徒步 = 绕湖转圈；力量 = 白天黑夜连着过。 */
import type { CardLook } from './palette';
import { drawClimb } from './climb';
import { LAPS, OCEAN, RIVERS, ROUTES, type FeatId, type Stop } from './feats';

type Ctx = CanvasRenderingContext2D;
const art = (rows: string) => rows.trim().split(/\s+/);
/** 城市的地标，11 格宽，高矮不一。# 主体，o 亮面，+ 高光。 */
const LANDMARKS: Record<Stop, string[]> = {
  beijing: art(`.....+..... .....#..... ....###.... ...#####... .#########. ....ooo.... ...#####... ..#######.. ########### ...ooooo... ..#######.. .#########. ########### ..o#o#o#o.. ..o#o#o#o.. ..ooooooo.. .+++++++++. +++++++++++`),
  tianjin: art(`....+++.... ..##.#.##.. .#..o#o..#. .#...#...#. #.o..#..o.# +...###...+ #####+##### +...###...+ #.o..#..o.# .#...#...#. .#..o#o..#. ..##.#.##.. ....+++.... ....#.#.... ...##.##... ...#...#... ..##...##.. ..#.....#.. ooooooooooo`),
  shanghai: art(`.....+..... .....#..... .....#..... .....#..... .....#..... ....###.... ....#o#.... ....###.... .....#..... .....#..... .....#..... ....###.... ...#####... ..#ooooo#.. ..#######.. ..#ooooo#.. ...#####... ....#.#.... ....#.#.... ....#.#.... ....#.#.... ...#####... ..#ooooo#.. ..#######.. ...#####... ..##.#.##.. .##..#..##. ooooooooooo`),
  guangzhou: art(`.....+..... .....#..... .....#..... .....#..... .....#..... ...#####... ...#o#o#... ...##o##... ...#o#o#... ....###.... ....#o#.... ....###.... ....#o#.... .....##.... ....#o..... .....##.... ....#o#.... ....###.... ....#o#.... ...##o##... ...#o#o#... ...##o##... ..##o#o##.. ..#o#o#o#.. ..##o#o##.. .ooooooooo.`),
  singapore: art(`+++++++++++ ########### .#########. ##..###..## #o..#o#..o# ##..###..## #o..#o#..o# ##..###..## #o..#o#..o# ##..###..## #o..#o#..o# ##..###..## #o..#o#..o# ##..###..## ##..###..## ooooooooooo`),
  london: art(`.....+..... .....#..... .....#..... ....###.... ....###.... ...#####... ...#o#o#... ...#####... ..#######.. ..##+++##.. ..#+++++#.. ..#++#++#.. ..#+++++#.. ..##+++##.. ..#######.. ...#o#o#... ...#o#o#... ...#o#o#... ...#o#o#... ...#####... ...#o#o#... ...#o#o#... ...#o#o#... ..#######.. .ooooooooo.`),
  paris: art(`.....+..... .....#..... .....#..... .....#..... ....###.... .....#..... .....#..... ....###.... ....#o#.... ....#o#.... ....#o#.... ....###.... ...##o##... ...#o.o#... ...#o.o#... ...##.##... ..#######.. ..##o.o##.. ..#o...o#.. .##.###.##. .#o#...#o#. .##.....##. ##.......## ##.......## ooooooooooo`),
  rome: art(`...######## ..######### .#o#o#o#o## .#o#o#o#o## ########### #o#o#o#o#o# #o#o#o#o#o# ########### #o#o#o#o#o# #o#o#o#o#o# #o#o#o#o#o# ########### +++++++++++`),
  athens: art(`.....#..... ...##o##... .##ooooo##. ########### +++++++++++ .#.#.#.#.#. .#.#.#.#.#. .#.#.#.#.#. .#.#.#.#.#. .#.#.#.#.#. .#.#.#.#.#. +++++++++++ ########### ooooooooooo`),
  cairo: art(`.....+..... .....#o.... ....##o.... ....##oo... ...###oo... ...###ooo.. ..####ooo.. ..#####ooo. .######ooo. .######oooo #######oooo +++++++++++`),
};
const SUN = art(`...#... .#...#. ..###.. #.###.# ..###.. .#...#. ...#...`);
const MOON = art(`..###.. .##.... ##..... ##..... ##..... .##.... ..###..`);
const WRECK = art(`...oo.oo.oo.oo... ...##.##.##.##... ...##.##.##.##... ..#############.. ################# #o#o#o#o#o#o#o#o. .###############. ..#############..`);
/** 湖心：西湖一座塔，中央公园几棵树。 */
const PAGODA = art(`.....+..... .....#..... ....###.... ...#####... ....#o#.... ..#######.. ....#o#.... .#########. ...##o##... ...##o##... .ooooooooo. ooooooooooo`);
const GROVE = art(`...#....... ..###...#.. .#####.###. ..###.##### .#####.###. #######o### ...o...o#.. ...o...o... .ooooooooo. ooooooooooo`);
const FLAG = [[1, 5], [2, 5], [3, 5], [1, 4], [2, 4]] as const;

export interface FeatPaint { look: CardLook; amount: number; china: boolean }
/** 山名、城市名这些字由牌面排版：横竖位置（0–1）和什么时候亮。 */
export interface Mark { key: string; left: number; top: number; at: number }

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
/** 线走到全程的 `at` 时，动画放到了哪（0–1）。 */
export const uneased = (at: number) => { const p = Math.min(1, Math.max(0, at)); return p < 0.5 ? Math.sqrt(p / 2) : 1 - Math.sqrt((1 - p) / 2); };

const board = (ctx: Ctx, width: number, height: number, columns: number) => {
  const cell = width / columns;
  const rows = Math.floor(height / cell);
  const top = height - rows * cell;
  const gap = cell * 0.1;
  const dot = (x: number, y: number, color: string, alpha = 1) => {
    if (x < 0 || x >= columns || y < 0 || y >= rows || alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = color;
    ctx.fillRect(x * cell + gap / 2, top + y * cell + gap / 2, cell - gap, cell - gap);
  };
  const stamp = (bitmap: readonly string[], x: number, y: number, ink: Record<string, string>, alpha = 1) => {
    bitmap.forEach((line, dy) => [...line].forEach((bit, dx) => { if (bit !== '.') dot(x + dx, y + dy, ink[bit] ?? ink['#']!, alpha); }));
  };
  const flag = (x: number, y: number, pole: string, cloth: string) => {
    for (let up = 1; up < 6; up += 1) dot(x, y - up, pole);
    for (const [dx, dy] of FLAG) dot(x + dx, y - dy, cloth);
  };
  return { rows, dot, stamp, flag };
};

const RUN_COLUMNS = 64;
const slotAt = (index: number) => Math.round((index + 0.5) * (RUN_COLUMNS / 5));
/** 城市等距排开，两座城市之间按比例走。 */
const roadAt = (stops: readonly { meters: number }[], meters: number) => {
  const next = stops.findIndex((stop) => stop.meters > meters);
  if (next < 0) return slotAt(stops.length - 1);
  const [a, b] = [stops[next - 1]!, stops[next]!];
  return slotAt(next - 1) + (slotAt(next) - slotAt(next - 1)) * (meters - a.meters) / (b.meters - a.meters);
};
const drawRun = (ctx: Ctx, { look, amount, china }: FeatPaint, width: number, height: number, lit: number) => {
  const { rows, dot, stamp } = board(ctx, width, height, RUN_COLUMNS);
  const stops = china ? ROUTES.china : ROUTES.europe;
  const ground = rows - 4;
  const from = slotAt(0);
  const goal = roadAt(stops, amount);
  const now = from + (goal - from) * lit;
  for (let x = 0; x < RUN_COLUMNS; x += 1) {
    for (const y of [1, 2, 3]) dot(x, ground + y, look.ink, y === 2 && x % 4 < 2 ? 0.34 : 0.16);
    if (x >= from && x <= now) for (const y of [1, 2, 3]) dot(x, ground + y, look.accent);
  }
  stops.forEach((stop, index) => {
    const bitmap = LANDMARKS[stop.key];
    const reached = slotAt(index) <= now + 0.01 && stop.meters <= amount;
    stamp(bitmap, slotAt(index) - 5, ground - bitmap.length + 1, reached ? { '#': look.ink, o: look.accent, '+': look.second } : { '#': look.ink }, reached ? 1 : 0.2);
  });
  // 跑到半路：线头上一小块亮色。
  if (lit < 1 || !stops.some((stop, index) => stop.meters <= amount && Math.abs(slotAt(index) - goal) < 1)) for (const dx of [0, 1]) for (const y of [0, 1, 2, 3]) dot(Math.round(now) + dx, ground + y, look.second);
};

const RIDE_COLUMNS = 60;
const riverLength = (meters: number) => Math.max(3, Math.round(meters / RIVERS[RIVERS.length - 1]!.meters * (RIDE_COLUMNS - 8)));
const drawRide = (ctx: Ctx, { look, amount }: FeatPaint, width: number, height: number, lit: number) => {
  const { rows, dot, flag } = board(ctx, width, height, RIDE_COLUMNS);
  const reach = amount * lit;
  RIVERS.forEach((river, index) => {
    const base = Math.round(rows * index / RIVERS.length) + 3;
    const length = riverLength(river.meters);
    const bend = (x: number) => Math.round(Math.sin(x * 0.55 + index * 1.7) * 1.3);
    for (let x = 0; x < length; x += 1) {
      const wet = x / length * river.meters < reach;
      for (const y of [0, 1]) dot(3 + x, base + bend(x) + y, wet ? look.accent : look.ink, wet ? 1 : 0.16);
    }
    if (reach >= river.meters) flag(3 + length, base + bend(length) + 2, look.ink, look.second);
    else { const x = Math.floor(reach / river.meters * length); for (const dx of [0, 1]) for (const dy of [-1, 0, 1, 2]) dot(3 + x + dx, base + bend(x) + dy, look.second); }
  });
};

const SWIM_COLUMNS = 52;
/** 海沟在右边，左边是搁着沉船的浅一点的海床。 */
const seabed = (x: number, rows: number) => {
  const shelf = Math.round(rows * OCEAN.titanic / OCEAN.floor);
  if (x < 22) return shelf + (x % 7 === 3 ? 1 : 0);
  const middle = 38;
  const span = Math.abs(x - middle);
  return span < 7 ? rows : Math.max(shelf, Math.round(rows - (span - 6) * rows * 0.085));
};
/** 画几程：来回很多趟时只留最后不满的那一趟和前两趟，线头停在真实的深度。 */
const swimLegs = (meters: number) => {
  const all = meters / OCEAN.floor;
  const done = Math.floor(all / 2) * 2;
  return Math.min(4, done) + all - done;
};
const drawSwim = (ctx: Ctx, { look, amount }: FeatPaint, width: number, height: number, lit: number) => {
  const { rows, dot, stamp } = board(ctx, width, height, SWIM_COLUMNS);
  const deep = rows - 2;
  for (let x = 0; x < SWIM_COLUMNS; x += 1) for (let y = 0; y < rows; y += 1) {
    const water = y < Math.min(rows - 1, seabed(x, deep));
    if (y === 0) dot(x, y, look.glow ?? look.ink, x % 5 === 4 ? 0.5 : 0.9);
    else if (water) dot(x, y, look.second, 0.5 - 0.42 * (y / rows));
    else dot(x, y, '#000000', 0.34);
  }
  const shelf = seabed(0, deep);
  const legs = swimLegs(amount);
  const reach = legs * lit;
  stamp(WRECK, 4, shelf - WRECK.length + 1, { '#': look.ink, o: look.accent }, reach * OCEAN.floor >= OCEAN.titanic ? 1 : 0.34);
  // 一程下去、一程上来，挨着排。
  let head: [number, number] = [32, 0];
  for (let leg = 0; leg < Math.ceil(reach); leg += 1) {
    const share = Math.min(1, reach - leg);
    const x = 32 + leg * 2 + (leg >> 1);
    const end = Math.round(share * (deep - 1));
    for (let step = 0; step <= end; step += 1) { const y = leg % 2 ? deep - 1 - step : step; dot(x, y, look.accent); head = [x, y]; }
    if (share >= 1 && leg + 1 < reach) dot(x + 1, leg % 2 ? 0 : deep - 1, look.accent);
  }
  for (const dx of [0, 1]) for (const dy of [0, 1]) dot(head[0] + dx, head[1] + dy, '#ffffff');
};

const HIKE_COLUMNS = 56;
const drawHike = (ctx: Ctx, { look, amount, china }: FeatPaint, width: number, height: number, lit: number) => {
  const { rows, dot, stamp } = board(ctx, width, height, HIKE_COLUMNS);
  const cx = HIKE_COLUMNS / 2 - 0.5;
  const cy = rows / 2 - 0.5;
  const rx = 23;
  const ry = Math.min(rows / 2 - 3, 16);
  const turns = amount / (china ? LAPS.westLake : LAPS.centralPark);
  // 圈数多就只转三圈，停在该停的位置。
  const reach = (Math.min(3, Math.floor(turns)) + turns % 1) * lit;
  const head = reach % 1;
  const angleAt = (x: number, y: number) => ((Math.atan2((x - cx) / rx, -(y - cy) / ry) / (Math.PI * 2)) + 1) % 1;
  for (let x = 0; x < HIKE_COLUMNS; x += 1) for (let y = 0; y < rows; y += 1) {
    const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
    const wobble = Math.sin(x * 1.9 + y * 2.7);
    if (r < 0.8) dot(x, y, look.second, 0.62 + 0.14 * wobble);
    else if (r < 1) {
      const at = angleAt(x, y);
      const walked = reach >= 1 || at <= head;
      dot(x, y, walked ? look.accent : look.ink, walked ? (reach >= 1 && at > head ? 0.72 : 1) : 0.16);
    } else if (r > 1.1 && wobble > 0.86) { dot(x, y, look.glow ?? look.ink, 0.8); dot(x, y + 1, look.ink, 0.5); }
  }
  const island = china ? PAGODA : GROVE;
  stamp(island, Math.round(cx) - 5, Math.round(cy - island.length / 2), china ? { '#': look.accent, o: look.ink, '+': look.ink } : { '#': look.glow ?? look.ink, o: look.ink });
  const a = head * Math.PI * 2;
  const hx = Math.round(cx + Math.sin(a) * rx * 0.9);
  const hy = Math.round(cy - Math.cos(a) * ry * 0.9);
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) dot(hx + dx, hy + dy, dx || dy ? look.ink : '#ffffff');
};

const NIGHT_COLUMNS = 63;
/** 画几天：练满的加上正在练的这一天，最多一个星期。 */
const daysShown = (seconds: number) => Math.min(7, Math.floor(seconds / 86_400) + 1);
const drawStrength = (ctx: Ctx, { look, amount }: FeatPaint, width: number, height: number, lit: number) => {
  const { rows, dot, stamp } = board(ctx, width, height, NIGHT_COLUMNS);
  const days = daysShown(amount);
  const period = NIGHT_COLUMNS / days;
  const middle = Math.round(rows / 2);
  const swing = Math.min(8, rows / 2 - 11);
  const curve = (x: number) => Math.round(middle - Math.sin((x + 0.5) / period * Math.PI * 2) * swing);
  const end = Math.min(1, amount / 86_400 / days) * (NIGHT_COLUMNS - 1) * lit;
  for (let x = 0; x < NIGHT_COLUMNS; x += 1) {
    const night = (x + 0.5) % period >= period / 2;
    for (let y = 0; y < rows; y += 1) dot(x, y, night ? '#000000' : look.accent, night ? 0.2 : x <= end ? 0.16 : 0.06);
    const to = curve(x);
    const before = curve(Math.max(0, x - 1));
    const on = x <= end;
    for (let y = Math.min(before, to); y <= Math.max(before, to); y += 1) for (const dy of [0, 1]) dot(x, y + dy, on ? look.ink : look.second, on ? 1 : 0.4);
  }
  for (let day = 0; day < days; day += 1) {
    const noon = Math.round((day + 0.25) * period - 0.5);
    const midnight = Math.round((day + 0.75) * period - 0.5);
    stamp(SUN, noon - 3, curve(noon) - 9, { '#': look.accent }, end >= noon ? 1 : 0.3);
    stamp(MOON, midnight - 3, curve(midnight) + 4, { '#': look.glow ?? look.ink }, end >= midnight ? 1 : 0.3);
  }
  const x = Math.round(end);
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1, 2]) dot(x + dx, curve(x) + dy, look.accent);
};

const DRAW = { run: drawRun, ride: drawRide, swim: drawSwim, hike: drawHike, strength: drawStrength } as const;
export const drawFeat = (ctx: Ctx, id: FeatId, paint: FeatPaint, width: number, height: number, lit = 1) => {
  ctx.save();
  if (id === 'climb') drawClimb(ctx, paint.amount, width, height, { bg: paint.look.bg, ink: paint.look.ink, line: paint.look.accent, flag: paint.look.second, snow: paint.look.glow ?? paint.look.bg }, lit);
  else DRAW[id](ctx, paint, width, height, lit >= 1 ? 1 : ease(Math.max(0, lit)));
  ctx.restore();
};

/** 跑步的城市名排在路下面，骑行的河名排在各自那条河上面，游泳的两个深度写在海床里。 */
export const roadMarks = (amount: number, china: boolean): Mark[] => {
  const stops = china ? ROUTES.china : ROUTES.europe;
  const goal = roadAt(stops, amount) - slotAt(0);
  return stops.map((stop, index) => ({ key: stop.key, left: (slotAt(index) + 0.5) / RUN_COLUMNS, top: 1, at: stop.meters > amount ? 2 : uneased((slotAt(index) - slotAt(0)) / Math.max(1, goal)) }));
};
export const riverMarks = (amount: number): Mark[] => RIVERS.map((river, index) => ({ key: river.key, left: 3 / RIDE_COLUMNS, top: (index + 1) / RIVERS.length, at: river.meters > amount ? 2 : uneased(river.meters / amount) }));
export const oceanMarks = (amount: number): Mark[] => {
  const legs = swimLegs(amount);
  return [
    { key: 'titanic', left: 0.06, top: OCEAN.titanic / OCEAN.floor, at: amount >= OCEAN.titanic ? uneased(OCEAN.titanic / OCEAN.floor / legs) : 2 },
    { key: 'floor', left: 0.06, top: 1, at: amount >= OCEAN.floor ? uneased(1 / legs) : 2 },
  ];
};

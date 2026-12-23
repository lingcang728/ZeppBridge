/* 地图的镜头：从整个世界推到去得最多的那一带。
 * - 去过的地方隔得很远（装下它们差不多要半个地球）：先停在世界上，各处依次亮起，再一口气推过去。
 * - 都在一片里：先推到能装下全部的那一片，挨个看一两处，最后停在去得最多的那里。
 * 位置只到后端给的约 3° 粗格，所以推到「这一带」为止，不会比一格更近。 */
import type { RecapCell } from '../../types/recap';
import { cellCentre, LAND_COLUMNS, LAND_ROWS } from './landDots';

/** 画面正中（粗点）和画面能装下多少个粗点宽。 */
export interface Camera { x: number; y: number; span: number }
interface Shot { from: number; to: number; camera: Camera }
export interface Tour { ms: number; home: RecapCell | null; /** 停在 `at`（0–1）时的镜头。 */ camera: (at: number) => Camera; /** 各处亮起来的进度。 */ lit: (at: number) => number; /** 停到终点以后的进度，用来画取景角。 */ settled: (at: number) => number }

const DEGREE = LAND_COLUMNS / 360;
const WORLD: Camera = { x: LAND_COLUMNS / 2, y: LAND_ROWS / 2, span: LAND_COLUMNS };
/** 装下全部要宽过这么多，就当是「去过好几片地方」。 */
const FAR_APART = 130 * DEGREE;
const REGION_LEAST = 62 * DEGREE;
const HOME_SPAN = 38 * DEGREE;
/** 顺路看的那几处，彼此和终点至少隔这么远才值得单独停。 */
const STOP_APART = 5 * DEGREE;
const STOPS = 2;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const part = (at: number, from: number, to: number) => clamp((at - from) / Math.max(1, to - from));

/** 两个镜头之间：宽度按倍数变，远近变化大时画面里有一点始终不动，看着是「推过去」而不是边平移边放大。 */
const between = (a: Camera, b: Camera, t: number): Camera => {
  const span = a.span * (b.span / a.span) ** t;
  const zoomed = Math.abs(Math.log(b.span / a.span)) > 0.2;
  const weight = zoomed ? (a.span - span) / (a.span - b.span) : t;
  const x = a.x + (b.x - a.x) * weight;
  const y = a.y + (b.y - a.y) * weight;
  // 平移得远就先拉开一点再落下。
  const away = zoomed ? 0 : Math.hypot(b.x - a.x, b.y - a.y) / b.span;
  return { x, y, span: span * (1 + Math.min(0.6, away) * Math.sin(Math.PI * t)) };
};

export const planTour = (cells: readonly RecapCell[], aspect: number): Tour => {
  const home = cells.reduce<RecapCell | null>((best, cell) => (!best || cell.count > best.count ? cell : best), null);
  if (!home) return { ms: 0, home, camera: () => WORLD, lit: () => 1, settled: () => 0 };
  const centre = cellCentre(home);
  /** 横坐标取离终点近的那一侧，越过 180° 也连得上。 */
  const near = (cell: RecapCell) => { const at = cellCentre(cell); const dx = at.x - centre.x; return { x: at.x - Math.round(dx / LAND_COLUMNS) * LAND_COLUMNS, y: at.y, count: cell.count }; };
  const spots = cells.map(near);
  const xs = spots.map((spot) => spot.x);
  const ys = spots.map((spot) => spot.y);
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(REGION_LEAST, (east - west) * 1.5, (south - north) * 1.6 * aspect);
  const last: Camera = { ...centre, span: HOME_SPAN };
  const shots: Shot[] = [];
  let clock = 0;
  const go = (move: number, camera: Camera, hold: number) => { shots.push({ from: clock, to: clock + move, camera }); clock += move + hold; };

  let lights: [number, number];
  if (span > FAR_APART) {
    lights = [250, 1500];
    clock = 1900;
    go(2400, last, 0);
  } else {
    clock = 450;
    lights = [1500, 2600];
    go(1900, { x: (west + east) / 2, y: (north + south) / 2, span }, 350);
    const stops: typeof spots = [];
    for (const spot of [...spots].sort((a, b) => b.count - a.count)) {
      if (stops.length < STOPS && [centre, ...stops].every((other) => Math.hypot(other.x - spot.x, other.y - spot.y) >= STOP_APART)) stops.push(spot);
    }
    for (const stop of stops.reverse()) go(950, { x: stop.x, y: stop.y, span: HOME_SPAN * 1.15 }, 320);
    go(1050, last, 0);
  }
  const arrive = clock;
  const ms = arrive + 420;
  return {
    ms,
    home,
    camera: (at) => {
      const now = at * ms;
      let from = WORLD;
      for (const shot of shots) {
        if (now < shot.to) return between(from, shot.camera, ease(part(now, shot.from, shot.to)));
        from = shot.camera;
      }
      return from;
    },
    lit: (at) => part(at * ms, ...lights),
    settled: (at) => ease(part(at * ms, arrive, ms)),
  };
};

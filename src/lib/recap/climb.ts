/* 「全年爬升」那张牌：累计爬升和四座山比高矮。山按同一比例并排，亮线沿山脊从左走到右，过一个山顶插一面旗，
 * 停在累计高度的地方。爬不到第一座山的不发这张牌。 */
type Ctx = CanvasRenderingContext2D;
export type PeakKey = 'tai' | 'fuji' | 'blanc' | 'everest';
interface Peak { key: PeakKey; meters: number; /** 山顶在第几列。 */ at: number; /** 山脚离山顶几列。 */ half: number; tone: string }
export const PEAKS: readonly Peak[] = [
  { key: 'tai', meters: 1533, at: 7, half: 6.9, tone: '#7f97ae' },
  { key: 'fuji', meters: 3776, at: 19.5, half: 9.9, tone: '#94aabf' },
  { key: 'blanc', meters: 4806, at: 33.5, half: 11.5, tone: '#aebfd0' },
  { key: 'everest', meters: 8849, at: 48, half: 16, tone: '#c5d2de' },
];
export const PEAK_COLUMNS = 58;
const TOP = PEAKS[PEAKS.length - 1]!;
/** 旗杆连旗子一共高几格。 */
const FLAG_ROWS = 7;
/** 雪线：三千米以上的山，最上面这一截是白的。 */
const SNOW = { above: 3000, from: 0.76 };

/** 翻过了哪几座、下一座是哪座。 */
export const climbed = (meters: number) => ({
  done: PEAKS.filter((peak) => peak.meters <= meters),
  next: PEAKS.find((peak) => peak.meters > meters) ?? null,
});
export const peakLeft = (key: PeakKey) => ((PEAKS.find((peak) => peak.key === key)!.at + 0.5) / PEAK_COLUMNS);

/** 亮线走过的格子，和每面旗插在第几格。`rows` 是最高那座山画几格高。 */
export const planClimb = (meters: number, rows: number) => {
  const scale = rows / TOP.meters;
  const rise = (peak: Peak) => Math.round(peak.meters * scale);
  /* 山顶落在两列中间时，两列都到顶。 */
  const height = (peak: Peak, x: number) => Math.max(0, Math.round(rise(peak) * (1 - Math.max(0, Math.abs(x - peak.at) - (peak.at % 1)) / peak.half)));
  const { done, next } = climbed(meters);
  const before = (x: number) => Math.max(0, ...done.map((peak) => height(peak, x)));
  const path: [number, number][] = [];
  let level = 0;
  const walk = (x: number, to: number) => {
    while (level !== to) { path.push([x, level]); level += Math.sign(to - level); }
    path.push([x, level]);
  };
  /** 还没登顶就不画到顶。 */
  const goal = next ? Math.min(rise(next) - 1, Math.round(meters * scale)) : 0;
  const end = next ? Math.floor(next.at) : Math.floor(TOP.at);
  for (let x = 0; x <= end; x += 1) {
    const ahead = next ? height(next, x) : 0;
    if (ahead > before(x)) {
      walk(x, Math.min(ahead, goal));
      if (level >= goal) break;
    } else walk(x, before(x));
  }
  const flags = done.map((peak) => {
    const near = path.flatMap(([x, y], index) => (Math.abs(x - peak.at) < 2 ? [{ y, index }] : []));
    const top = Math.max(...near.map((cell) => cell.y));
    return near.find((cell) => cell.y === top)!.index;
  });
  return { path, flags, height, rise };
};

/** 起步和收尾慢一点。 */
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
const uneased = (at: number) => (at < 0.5 ? Math.sqrt(at / 2) : 1 - Math.sqrt((1 - at) / 2));
/** 每座翻过的山在整段动画的哪一刻（0–1）登顶：山名跟着亮。 */
export const summitTimes = (meters: number) => {
  const { path, flags } = planClimb(meters, 30);
  return flags.map((index) => uneased(index / Math.max(1, path.length - 1)));
};

export const drawClimb = (ctx: Ctx, meters: number, width: number, height: number, colors: { bg: string; ink: string; line: string; flag: string; snow: string }, lit = 1) => {
  const cell = width / PEAK_COLUMNS;
  const gap = cell * 0.1;
  // 山顶要插旗的，最高那座上面留出旗子的位置。
  const rows = Math.max(12, Math.min(34, Math.floor(height / cell) - (climbed(meters).next ? 1 : FLAG_ROWS)));
  const { path, flags, height: rowsAt, rise } = planClimb(meters, rows);
  const fill = (x: number, y: number) => ctx.fillRect(x * cell + gap / 2, height - (y + 1) * cell + gap / 2, cell - gap, cell - gap);
  ctx.save();
  for (const peak of [...PEAKS].reverse()) {
    for (let x = 0; x < PEAK_COLUMNS; x += 1) for (let y = 0; y < rowsAt(peak, x); y += 1) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(x * cell, height - (y + 1) * cell, cell + 0.5, cell + 0.5);
      ctx.fillStyle = peak.meters > SNOW.above && y + 1 > rise(peak) * SNOW.from ? colors.snow : peak.tone;
      fill(x, y);
      // 背阴的一面压暗一点。
      if (x > peak.at) { ctx.globalAlpha = 0.09; ctx.fillStyle = colors.ink; fill(x, y); }
    }
  }
  ctx.globalAlpha = 1;
  const now = Math.round(ease(Math.min(1, Math.max(0, lit))) * (path.length - 1));
  ctx.fillStyle = colors.line;
  for (const [x, y] of path.slice(0, now + 1)) fill(x, y);
  flags.forEach((index) => {
    if (now < index) return;
    const [x, y] = path[index]!;
    ctx.fillStyle = colors.ink;
    for (let up = 1; up < 6; up += 1) fill(x, y + up);
    ctx.fillStyle = colors.flag;
    for (const [dx, dy] of [[1, 5], [2, 5], [3, 5], [1, 4], [2, 4]] as const) fill(x + dx, y + dy);
  });
  // 人在哪：亮线头上的一小块，登顶了就只剩旗子。
  if (!flags.includes(now)) {
    const [x, y] = path[now]!;
    ctx.fillStyle = colors.flag;
    for (const [dx, dy] of [[0, 1], [0, 2], [-1, 1], [-1, 2]] as const) if (x + dx >= 0) fill(x + dx, y + dy);
  }
  ctx.restore();
};

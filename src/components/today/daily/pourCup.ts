/**
 * 杯子从自己的格子里飞到瓶口上方倒水，倒完再飞回来。
 *
 * 杯子绕着自己的杯口左沿歪（样式里的 transform-origin），所以整段倾倒里杯口一步不挪，水一直从那一点流出来。
 */
import { exemptFromSettle } from '../../../lib/motion/interrupt';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { quietGlass } from '../../../lib/motion/quietGlass';
import { BACK_EASE, OPEN_EASE, easeAt, paced } from '../../../lib/motion/timing';

/** 实物图里杯口左沿在哪（占图宽、图高的比例）。样式里的 transform-origin 要和它一致。 */
const RIM = { x: 0.12, y: 0.19 };
const REACH = paced(340);
const BACK = paced(420);
/** 停倒以后还滴几滴，杯子先别走。 */
const DRIP = paced(170);
/** 歪到多少度开始出水、倒到底时歪到多少度。 */
const TIP = 54;
const EMPTY = 84;
const STEPS = 14;

/** `lip`：瓶口上方要出水的那一点（看不见的定位点）。返回多久以后开始出水；不做动画时是 0。 */
export const pourCup = (button: HTMLElement, lip: HTMLElement, pourMs: number): number => {
  const cup = button.querySelector<HTMLElement>('.tumbler'), room = button.parentElement;
  if (!cup || !room || lessMotion()) return 0;
  const now = new DOMMatrixReadOnly(getComputedStyle(cup).transform);
  const water = cup.querySelector<HTMLElement>('.full')!;
  for (const old of cup.getAnimations({ subtree: true })) old.cancel();
  const home = cup.getBoundingClientRect(), to = lip.getBoundingClientRect();
  const k = room.getBoundingClientRect().width / room.offsetWidth || 1;
  const x = (to.left - home.left - home.width * RIM.x) / k, y = (to.top - home.top - home.height * RIM.y) / k;
  // 连点同一杯：从它此刻的位置接着走，不先跳回格子里。
  const from = { x: now.e, y: now.f, tilt: (-Math.atan2(now.b, now.a) * 180) / Math.PI };
  const far = Math.min(1, Math.hypot(x - from.x, y - from.y) / 60);
  const reach = REACH * (0.4 + 0.6 * far), total = reach + pourMs + DRIP + BACK;

  const frames: Keyframe[] = [];
  const at = (ms: number, px: number, py: number, tilt: number) => frames.push({
    offset: Math.min(1, ms / total), transform: `translate(${px.toFixed(2)}px, ${py.toFixed(2)}px) rotate(${(-tilt).toFixed(2)}deg)`,
  });
  const smooth = (p: number) => { const t = Math.min(1, Math.max(0, p)); return t * t * (3 - 2 * t); };
  for (let i = 0; i <= STEPS; i += 1) {
    const p = i / STEPS, e = easeAt(OPEN_EASE, p);
    at(reach * p, from.x + (x - from.x) * e, from.y + (y - from.y) * e - 24 * far * Math.sin(Math.PI * e), from.tilt + (TIP - from.tilt) * smooth((p - 0.35) / 0.65));
  }
  for (let i = 1; i <= STEPS; i += 1) at(reach + (pourMs * i) / STEPS, x, y, TIP + (EMPTY - TIP) * smooth(i / STEPS));
  at(reach + pourMs + DRIP, x, y, EMPTY - 6);
  for (let i = 1; i <= STEPS; i += 1) {
    const p = i / STEPS, e = easeAt(BACK_EASE, p);
    at(reach + pourMs + DRIP + BACK * p, x * (1 - e), y * (1 - e) - 20 * Math.sin(Math.PI * e), (EMPTY - 6) * (1 - smooth(p / 0.7)));
  }
  quietGlass(total);
  exemptFromSettle(cup.animate(frames, { duration: total }));
  // 倒的时候水见底，露出底下那只空杯；回到格子里又是满的一杯。
  exemptFromSettle(water.animate([
    { opacity: 1 }, { opacity: 1, offset: reach / total }, { opacity: 0, offset: (reach + pourMs) / total }, { opacity: 0, offset: 1 - BACK * 0.5 / total }, { opacity: 1 },
  ], { duration: total }));
  button.animate([{ zIndex: 5 }, { zIndex: 5 }], { duration: total });
  return reach;
};

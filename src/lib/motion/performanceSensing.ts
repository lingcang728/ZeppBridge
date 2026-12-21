import { cores, LOW_BATTERY, motionTier, power, readTier, saveTier, tierFromCores, tierFromFrames } from './tier';

/**
 * 动效预算的「量」那一半（批次 6）：首启空闲时量 48 帧定档、看电源。从 performance.ts 拆出来，
 * 外壳就绪后才 `import()`（AppShell），不进首屏关键路径（首屏体积预算）。
 */
const WARMUP_FRAMES = 6;
const SETTLE_BEFORE_MEASURE_MS = 3500;

const measureFrames = (count: number): Promise<number[] | null> => new Promise((resolve) => {
  const intervals: number[] = [];
  let warmup = 0;
  let last = 0;
  const step = (ts: number) => {
    // 窗口切走或未获焦点（Chromium 后台/遮挡节流）时放弃本次测量，避免把高配机误判成低档永久锁死。
    if (document.hidden || !document.hasFocus()) { resolve(null); return; }
    if (last) {
      if (warmup < WARMUP_FRAMES) warmup += 1;
      else intervals.push(ts - last);
    }
    last = ts;
    if (intervals.length >= count) resolve(intervals);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});

let started = false;
/**
 * 桌面外壳就绪后调一次：开始看电源；没量过档位的话，等首屏落定再空闲量 48 帧。
 * 开发模式（Vite 按需编译会随机卡顿主线程）不做持久化降档，免得预览浏览器被永久锁成低特效。
 * 量的时候窗口被切走或失焦就作罢，下次启动再量。
 */
export const startMotionSensing = (): void => {
  if (started || typeof window === 'undefined') return;
  started = true;
  void watchPower();
  if (import.meta.env.DEV || readTier()) return;
  const idle = (run: () => void) => ('requestIdleCallback' in window
    ? window.requestIdleCallback(run, { timeout: 4000 }) : globalThis.setTimeout(run, 1500));
  const probe = (retriesLeft: number) => {
    idle(() => {
      void measureFrames(48).then((intervals) => {
        if (!intervals) { started = false; return; }
        const ceiling = tierFromCores(cores());
        const tier = tierFromFrames(intervals, ceiling);
        // 8 核以上高配机首次偶发量到 low 时复测一次再落盘，避免冷启动偶发尖峰永久关掉全站动效。
        if (ceiling === 'high' && tier === 'low' && retriesLeft > 0) {
          globalThis.setTimeout(() => probe(retriesLeft - 1), SETTLE_BEFORE_MEASURE_MS);
          return;
        }
        motionTier.value = tier;
        saveTier(tier);
      });
    });
  };
  globalThis.setTimeout(() => probe(1), SETTLE_BEFORE_MEASURE_MS);
};

type Battery = EventTarget & { charging: boolean; level: number };
const watchPower = async () => {
  const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> };
  if (!nav.getBattery) return;
  try {
    const battery = await nav.getBattery();
    const update = () => {
      power.value = { onBattery: !battery.charging, low: !battery.charging && battery.level <= LOW_BATTERY };
    };
    update();
    battery.addEventListener('chargingchange', update);
    battery.addEventListener('levelchange', update);
  } catch { /* 拿不到电池信息就当插着电 */ }
};

/**
 * 概览上的年度回顾请柬：12 月 15 日到第二年 1 月底出现。关掉只是收成标题旁的一枚小胶囊，
 * 点胶囊原路长回来；收起记到那一年，换一年重新邀请。
 */
import { computed, nextTick, ref, shallowRef } from 'vue';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { today } from '../lib/currentDay';
import { flyCardChip } from '../lib/motion/chipFlight';
import { createFold } from '../lib/motion/fold';
import { reducedMotion } from '../lib/motion/cards';
import { OPEN_EASE, paced } from '../lib/motion/timing';
import { recapSeason, recapYear } from '../lib/recap/season';

const STORAGE_KEY = 'zeppbridge.recap.dismissed';
const read = () => { try { return Number(window.localStorage.getItem(STORAGE_KEY)); } catch { return 0; } };
const dismissed = ref(read());
const card = shallowRef<HTMLElement | null>(null);
const chip = shallowRef<HTMLElement | null>(null);
/** 正在卡和胶囊之间飞：胶囊先藏着。 */
const flying = ref(false);

const save = (year: number) => {
  dismissed.value = year;
  try { window.localStorage.setItem(STORAGE_KEY, String(year)); } catch { /* 本机存储不可用：这次先收起。 */ }
};
const gone = (el: HTMLElement) => () => { el.style.display = 'none'; return () => { el.style.display = ''; }; };

export const useRecapInvite = () => {
  const day = computed(() => dayKey(today()));
  const year = computed(() => recapYear(day.value));
  const inSeason = computed(() => recapSeason(day.value));
  const folded = computed(() => dismissed.value >= year.value);

  /** 卡 ↔ 胶囊：一块板沿弧线变形，下面的内容同时让位。 */
  const fly = async (leaving: boolean, settle: () => void) => {
    const el = card.value;
    const pill = chip.value;
    if (!el || !pill || reducedMotion()) { settle(); return; }
    const timing = { duration: paced(520), easing: OPEN_EASE };
    const radius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 26;
    // 胶囊排在请柬下面：请柬让出位置以后它会跟着上移，两头都按上移后的位置飞，落地才不会再跳一下。
    const back = gone(el)();
    const small = pill.getBoundingClientRect();
    back();
    const flight = flyCardChip({ from: leaving ? el : pill, to: leaving ? pill : el, ...(leaving ? { toRect: small } : { fromRect: small }), radius, ...timing });
    el.style.visibility = 'hidden';
    const slot = createFold(el, gone(el), { from: leaving ? 1 : 0, clip: false });
    void slot.to(leaving ? 0 : 1, timing);
    await flight.finished;
    settle();
    await nextTick();
    slot.cancel();
    el.style.visibility = '';
    flying.value = false;
    await nextTick();
    flight.remove();
  };

  return {
    year, inSeason, folded, flying, card, chip,
    dismiss: async () => {
      if (flying.value || folded.value) return;
      flying.value = true;
      await fly(true, () => save(year.value));
      flying.value = false;
    },
    restore: async () => {
      if (flying.value || !folded.value) return;
      flying.value = true;
      save(0);
      await nextTick();
      await fly(false, () => undefined);
      flying.value = false;
    },
  };
};

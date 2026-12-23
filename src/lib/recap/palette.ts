/* 年度回顾每张牌的颜色和牌背图案。深浅主题下都一样——它们是牌，也是分享图。 */
import type { BitmapInk } from './pixel';
import type { BitmapName } from './bitmaps';
import type { DayPart, RecapCardId } from './view';

export interface CardLook { bg: string; ink: string; accent: string; art: BitmapName; second: string; /** 图案里的高光；不写就用字的颜色。 */ glow?: string }
const LOOKS: Record<RecapCardId, CardLook> = {
  cover: { bg: '#15171c', ink: '#f6f4ef', accent: '#f2a550', art: 'star', second: '#f6e3b8' },
  places: { bg: '#0f2f38', ink: '#eef7f5', accent: '#ffc65c', art: 'globe', second: '#5fc3b8' },
  numbers: { bg: '#f1e7d3', ink: '#1d1a14', accent: '#d8452f', art: 'bars', second: '#f29b45' },
  run: { bg: '#f4795b', ink: '#2b0f0a', accent: '#fff4e2', art: 'shoe', second: '#ffd35c' },
  hike: { bg: '#ffdfae', ink: '#33200b', accent: '#c0531c', art: 'lake', second: '#4d9a94', glow: '#4f8a4a' },
  ride: { bg: '#cfe9dc', ink: '#12332a', accent: '#1f7fb0', art: 'bike', second: '#e0733d' },
  swim: { bg: '#0b3f66', ink: '#eaf6ff', accent: '#ffc65c', art: 'wave', second: '#5cc4e8', glow: '#d6f3ff' },
  strength: { bg: '#4a3a6e', ink: '#f6f1ff', accent: '#ffc65c', art: 'dumbbell', second: '#a89be0', glow: '#dfe3ff' },
  climb: { bg: '#dfe7ee', ink: '#16222c', accent: '#2b5f8a', art: 'climb', second: '#e0733d', glow: '#ffffff' },
  records: { bg: '#b8e06a', ink: '#17240c', accent: '#2d5a17', art: 'trophy', second: '#f6fbe4' },
  body: { bg: '#1f2558', ink: '#eef0ff', accent: '#ff8d9d', art: 'heart', second: '#9db4ff' },
  part: { bg: '#4a2a63', ink: '#fff3e0', accent: '#ffc65c', art: 'sun', second: '#f0785a' },
  poster: { bg: '#15171c', ink: '#f6f4ef', accent: '#f2a550', art: 'poster', second: '#5fc3b8' },
};
/** 收牌的信匣盒子：信封一样的米白。 */
export const BOX_LOOK: CardLook = { bg: '#f1e7d3', ink: '#1d1a14', accent: '#d8452f', second: '#f29b45', glow: '#fffaf0', art: 'letter' };
const PART: Record<DayPart, Partial<CardLook>> = {
  dawn: { bg: '#4a2a63', art: 'horizon' },
  morning: { bg: '#f4cf62', ink: '#2a1e06', accent: '#b5481f', second: '#3f86bd', art: 'sun', glow: '#fff6d8' },
  noon: { bg: '#8ccbe8', ink: '#0c2230', accent: '#0f5f93', second: '#fff3b8', art: 'sun', glow: '#ffffff' },
  evening: { bg: '#a8402f', ink: '#fff4ea', accent: '#ffd07a', second: '#ff9d6b', art: 'horizon' },
  night: { bg: '#2c2a5e', ink: '#f3f0ff', accent: '#ffd98a', second: '#8f8ae0', art: 'moon' },
  midnight: { bg: '#14162e', ink: '#e6e9ff', accent: '#ffd98a', second: '#6f7cd0', art: 'moon' },
};
export const lookOf = (id: RecapCardId, part?: DayPart | null): CardLook => (id === 'part' && part ? { ...LOOKS.part, ...PART[part] } : LOOKS[id]);
export const inkOf = (look: CardLook): BitmapInk => ({ '#': look.accent, o: look.second, '+': look.glow ?? look.ink });
export const lookVars = (look: CardLook) => ({ '--card-bg': look.bg, '--card-ink': look.ink, '--card-accent': look.accent, '--card-second': look.second });

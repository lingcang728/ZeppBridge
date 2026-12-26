/* 换机包里的「界面偏好」：哪些本机键跟着人走，哪些只属于这台电脑。
 *
 * 新加一个 localStorage 键，必须在这里归一类（tests/transfer-preferences.test.mjs 会查）：
 * 看的习惯、自己攒的模板、「已经看过」这类标记跟着走；窗口、显卡、更新收据、授权同意留在原机。 */

/** 带走。以 `*` 结尾的是一族键的前缀。 */
export const PORTABLE_KEYS = [
  'zb.album-wheel',
  'zb.sleep.factorsOpen',
  'zeppbridge-body-age-played',
  'zeppbridge-album-workouts',
  'zeppbridge-auto-sync-enabled',
  'zeppbridge-auto-sync-interval-minutes',
  'zeppbridge-chart-axis:v1',
  'zeppbridge-date-order',
  'zeppbridge-default-export-format',
  'zeppbridge-distance-unit',
  'zeppbridge-effects',
  'zeppbridge-locale',
  'zeppbridge-overview-pins',
  'zeppbridge-route-map-mode',
  'zeppbridge-suggest-cards',
  'zeppbridge-theme',
  'zeppbridge-time-format',
  'zeppbridge-type-override-recent',
  'zeppbridge-ui-scale',
  'zeppbridge-unrecognized-dismissed',
  'zeppbridge-workout-stage:v1:view',
  'zeppbridge-workout-stage:v2:*',
  'zeppbridge.ai.fileNameRule',
  'zeppbridge.ai.handoff.provider',
  'zeppbridge.ai.subscribed',
  'zeppbridge.labs',
  'zeppbridge.letters.authorRepliesSeen',
  'zeppbridge.letters.firstSeen',
  'zeppbridge.letters.received',
  'zeppbridge.overview.hideHero',
  'zeppbridge.plan.easySwapDismissed.v1',
  'zeppbridge-settings-layout',
  'zeppbridge.plan.templates.v1',
  'zeppbridge.plan.thresholds.v1',
  'zeppbridge.recap.dismissed',
  'zeppbridge.recap.kept',
  'zeppbridge.tour.diaryPanels',
  'zeppbridge.tour.firstLaunch',
  'zeppbridge.tour.letterPill',
  'zeppbridge.tour.mapLit',
  'zeppbridge.tour.quiet',
  'zeppbridge.tour.seen',
  'zeppbridge.tour.version',
  'zeppbridge.trend.range',
] as const;

/** 留在原机。 */
export const LOCAL_KEYS = [
  /* 没录完的力量训练草稿：当天就用掉了。 */
  'zeppbridge.strength-draft.v1',
  /* 还没送出去的「先记着」的回答：编号只在这台电脑的库里有效。 */
  'zeppbridge-held-answers',
  /* 地图要连外网，换一台电脑重新问一次。 */
  'zeppbridge-route-map-consent',
  /* 替用户按键：默认关，每台电脑自己开。 */
  'zeppbridge.ai.autoPaste',
  'zeppbridge.ai.autoTipSeen',
  /* 跟着显卡和窗口走。 */
  'zeppbridge.glassLens',
  'zeppbridge.motion.tier.v2',
  'zeppbridge-tray-hint',
  'zb.zoom-applied',
  /* 这台电脑上装过哪一版。 */
  'zeppbridge.update.acknowledgedVersion',
  'zeppbridge.update.auto',
  'zeppbridge.update.lastLaunchedVersion',
  'zeppbridge.update.receipt',
  /* 官网落地页，应用里不读。 */
  'zeppbridge-landing-locale',
  'zeppbridge-landing-theme',
  'zeppbridge.transfer.pending',
] as const;

const PENDING_KEY = 'zeppbridge.transfer.pending';

export const isPortableKey = (key: string) => PORTABLE_KEYS.some((name) => (
  name.endsWith('*') ? key.startsWith(name.slice(0, -1)) : key === name
));

/** 只留名单里的键：换机包是别处来的文件，不能往本机存储里写任意键。 */
const onlyPortable = (values: Record<string, unknown>): Record<string, string> => Object.fromEntries(
  Object.entries(values).filter((entry): entry is [string, string] => isPortableKey(entry[0]) && typeof entry[1] === 'string'),
);

export const collectPreferences = (storage: Storage = window.localStorage): Record<string, string> => {
  const all: Record<string, string> = {};
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key) all[key] = storage.getItem(key) ?? '';
  }
  return onlyPortable(all);
};

/** 先存着：偏好和库要一起换，库在下次启动时才换。取消恢复时传 null 清掉。 */
export const stashPreferences = (values: Record<string, string> | null, storage: Storage = window.localStorage) => {
  if (values && Object.keys(values).length) storage.setItem(PENDING_KEY, JSON.stringify(onlyPortable(values)));
  else storage.removeItem(PENDING_KEY);
};

/** 启动最早的时候调用：写进去之后，主题、语言这些模块读到的就是带来的值。 */
export const applyStashedPreferences = (storage: Storage = window.localStorage) => {
  const raw = storage.getItem(PENDING_KEY);
  if (!raw) return;
  storage.removeItem(PENDING_KEY);
  try {
    for (const [key, value] of Object.entries(onlyPortable(JSON.parse(raw) as Record<string, unknown>))) storage.setItem(key, value);
  } catch { /* 存坏了就保持本机原来的偏好。 */ }
};

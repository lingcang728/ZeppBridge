import { intlLocale } from '../i18n';
import { workoutNameMessages } from './workoutNames.i18n';
import { workoutLabel } from './labels';

/**
 * 运动类型 → 实物图（src/assets/objects 下的名字）。
 *
 * 图必须说真话：目录里每种运动都有自己的图；秒表只留给「AI 识别活动」和认不出的，不拿相近的器材顶替。
 * 用户给这次运动起的名字正好是一种运动（「匹克球」）时，以名字为准：手表目录里没有的项目，只能记成别的类型再改名。
 */
const RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['sport-trail', /^(trail_run|trail_running)$/],
  ['sport-treadmill', /^(indoor_run|indoor_running|treadmill)$/],
  ['sport-run-figure', /^(run|running|outdoor_run)$/],
  ['sport-indoor-ride', /^(indoor_cycling|spinning)$/],
  ['sport-ride', /^(ride|cycling|outdoor_cycling|road_cycling|mountain_biking|e_bike|bmx)$/],
  ['sport-hike', /^(hiking|rucking|mountaineering)$/],
  ['sport-indoor-walk', /^indoor_walking$/],
  ['sport-walk', /^(walking|race_walking|dog_walking)$/],
  ['sport-elliptical', /^elliptical$/],
  ['sport-rowing-machine', /^(rowing|rowing_machine|indoor_rowing)$/],
  ['sport-hiit', /^hiit$/],
  ['sport-free-training', /^free_training$/],
  ['sport-swim', /^(swim|swimming|pool_swimming|open_water_swimming|finswimming|artistic_swimming)$/],
  ['sport-yoga', /^(yoga|pilates|stretching|flexibility)$/],
  ['sport-climb', /^(rock_climbing|bouldering|climbing)$/],
  ['sport-ski', /^(alpine_skiing|cross_country_skiing|skiing)$/],
  ['sport-badminton', /^badminton$/],
  ['sport-tennis', /^tennis$/],
  ['sport-table-tennis', /^table_tennis$/],
  ['sport-pickleball', /^pickleball$/],
  ['sport-basketball', /^basketball$/],
  ['sport-soccer', /^(soccer|futsal)$/],
  ['sport-jump-rope', /^jump_rope$/],
  ['sport-training', /^(strength|weight_training|functional_training|core_training|indoor_fitness|cross_training|crossfit)$/],
  ['sport-kite', /^kite_flying$/],
  ['sport-shuttlecock-kick', /^shuttlecock$/],
  ['sport-jianzi', /^hacky_sack$/],
  ['sport-ice-skate', /^(ice_skating|indoor_ice_skating)$/],
  ['sport-roller-skate', /^roller_skating$/],
  ['sport-skateboard', /^skateboarding$/],
  ['sport-stairs', /^stair_climbing$/],
  ['sport-aerobics', /^(aerobics|aerobic_combo)$/],
  ['sport-row-boat', /^water_rowing$/],
  ['sport-kayak', /^kayaking$/],
  ['sport-snorkel', /^snorkeling$/],
  ['sport-motion-game', /^somatosensory_game$/],
];
/** 图名就是 `sport-` 加类型 key（下划线换成短横）的那些。 */
const OWN = new Set(`
  padel squash baseball softball cricket volleyball beach_volleyball handball dodgeball wall_ball water_polo
  sepak_takraw bowling bocce gateball billiards shuffleboard table_football darts archery frisbee hula_hoop jai_alai
  tug_of_war floorball ice_hockey curling parkour stair_climber stepper air_walker battle_rope gymnastics
  horizontal_bar parallel_bars mass_gymnastics swinging boxing kickboxing muay_thai cardio_combat karate judo jujitsu
  taekwondo wrestling kendo fencing martial_arts tai_chi dance modern_dance ballet ballroom_dance latin_dance
  jazz_dance street_dance hip_hop breaking pole_dance belly_dance folk_dance square_dance zumba sailing dragon_boat
  flowriding fishing horse_riding driving esports chess checkers weiqi bridge board_game
`.trim().split(/\s+/));

const UNKNOWN = 'body-aerobic';
const artOf = (key: string): string =>
  RULES.find(([, pattern]) => pattern.test(key))?.[0] ?? (OWN.has(key) ? `sport-${key.replace(/_/g, '-')}` : UNKNOWN);

/** 目录里没有的运动，按常见叫法认。 */
const ALIASES: Readonly<Record<string, string>> = { 匹克球: 'pickleball', 皮克球: 'pickleball', pickleball: 'pickleball', 跑步: 'run', running: 'run', 骑行: 'ride', cycling: 'ride', 游泳: 'pool_swimming', swimming: 'pool_swimming', 滑雪: 'alpine_skiing', skiing: 'alpine_skiing' };
/** 说不清是哪种运动的类型：名字里提到一种就算（「周三匹克球」）；别的类型要整个名字正好是一种运动才算。 */
const VAGUE = /^(unknown.*|activity|free_training|indoor_fitness|other|workout)$/;
const plain = (text: string) => text.toLocaleLowerCase().replace(/[\s·・\-_]+/g, ' ').trim();

let names: { built: string; list: [string, string][] } | null = null;
/** 名字 → 类型 key，长的在前（「沙滩排球」先于「排球」）。中英两份加当前语言，换了语言就重建。 */
const nameList = () => {
  // 语言包晚到一步时先回落英文名：拿一个各语言写法不同的词一起记，到了再重建。
  const built = `${intlLocale()}|${workoutLabel('swinging')}`;
  if (names?.built === built) return names.list;
  const found = new Map<string, string>(Object.entries(ALIASES));
  const { zh, en } = workoutNameMessages as unknown as Record<'zh' | 'en', Record<string, string>>;
  for (const key of Object.keys(zh)) for (const label of [zh[key]!, en[key]!, workoutLabel(key)]) if (artOf(key) !== UNKNOWN) found.set(plain(label), key);
  names = { built, list: [...found].sort((a, b) => b[0].length - a[0].length) };
  return names.list;
};
/** 拉丁字母的名字要整词对上，免得 `run` 认到 `brunch`；中日韩文没有空格，含着就算。 */
const mentions = (text: string, name: string) => (/^[\u3040-\u9fff\uac00-\ud7af]/.test(name) ? text.includes(name) : ` ${text} `.includes(` ${name} `));

export const sportArt = (type: string, title?: string | null): string => {
  const key = type.trim().toLowerCase();
  const text = plain(title ?? '');
  const named = text && nameList().find(([name]) => (VAGUE.test(key) ? mentions(text, name) : text === name))?.[1];
  // 名字就是它自己类型的叫法（几种类型同名时）：照类型画。
  return named && plain(workoutLabel(key)) !== text ? artOf(named) : artOf(key);
};

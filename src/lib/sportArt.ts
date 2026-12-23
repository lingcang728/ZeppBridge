/**
 * 运动类型 → 实物图（src/assets/objects 下的名字）。只看类型的 key，不看显示名。
 *
 * 图必须说真话：没有专门画过的项目用秒表（一次计时的活动），不拿相近的器材顶替。
 */
const RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['sport-trail', /^(trail_run|trail_running)$/],
  ['sport-run', /^(run|running|outdoor_run|indoor_run|treadmill)$/],
  ['sport-indoor-ride', /^(indoor_cycling|spinning)$/],
  ['sport-ride', /^(ride|cycling|outdoor_cycling|road_cycling|mountain_biking|e_bike|bmx)$/],
  ['sport-hike', /^(hiking|rucking|mountaineering)$/],
  ['sport-walk', /^(walking|indoor_walking|race_walking|dog_walking)$/],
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
  ['sport-training', /^(strength|weight_training|functional_training|core_training|hiit|indoor_fitness|cross_training|free_training|crossfit)$/],
];

export const sportArt = (type: string): string => {
  const key = type.trim().toLowerCase();
  return RULES.find(([, pattern]) => pattern.test(key))?.[0] ?? 'body-aerobic';
};

<script setup lang="ts">
/**
 * 运动时的天气（运动历史摘要的 weatherInfo，core::decoder::workout_cloud_summary::WorkoutWeather）：
 * 概要卡设备名右边一排三块——气温和天气、湿度、风速和风向。云端没给的块不出。
 *
 * 天气只认核对过的几个编号（白天 / 夜间的晴与多云、阴）；别的编号只写气温，图标换温度计，不猜。
 * 风向箭头指向风吹去的方向：「西风」从西边吹来，箭头朝东。
 */
import { computed } from 'vue';
import type { WorkoutWeather } from '../../types';
import { intlLocale } from '../../i18n';
import { useWeatherText } from './weather.i18n';

const props = defineProps<{ weather: WorkoutWeather }>();
const t = useWeatherText();

type Sky = 'clear' | 'clearNight' | 'cloudy' | 'cloudyNight' | 'overcast';
const SKY: Record<number, Sky> = { 3: 'clear', 28: 'clearNight', 0: 'cloudy', 26: 'cloudyNight', 4: 'overcast' };
const sky = computed<Sky | null>(() => (props.weather.condition_code != null ? SKY[props.weather.condition_code] ?? null : null));
/** 风吹去的方向，从正北顺时针的角度。 */
const DOWNWIND: Record<string, number> = { N: 180, NE: 225, E: 270, SE: 315, S: 0, SW: 45, W: 90, NW: 135 };
const number = (value: number) => value.toLocaleString(intlLocale(), { maximumFractionDigits: 0 });

const temperature = computed(() => (props.weather.temperature_c != null ? `${number(props.weather.temperature_c)}°` : null));
const humidity = computed(() => (props.weather.humidity_pct != null ? `${number(props.weather.humidity_pct)}%` : null));
const wind = computed(() => {
  const { wind_speed_kmh: speed, wind_direction: direction } = props.weather;
  if (speed == null && !direction) return null;
  return {
    speed: speed != null ? number(speed) : null,
    name: direction ? t.value.wind[direction] : null,
    angle: direction ? DOWNWIND[direction] : null,
  };
});
</script>

<template>
  <div class="weather" role="group" :aria-label="t.aria">
    <span v-if="temperature" class="wx">
      <svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">
        <template v-if="sky === 'clear'">
          <circle cx="12" cy="12" r="4.6" fill="var(--wx-sun)" />
          <path d="M12 2.6v2.3M12 19.1v2.3M2.6 12h2.3M19.1 12h2.3M5.4 5.4 7 7M17 17l1.6 1.6M5.4 18.6 7 17M17 7l1.6-1.6" stroke="var(--wx-sun)" stroke-width="2" stroke-linecap="round" />
        </template>
        <path v-else-if="sky === 'clearNight'" d="M15.4 3.2a8.6 8.6 0 1 0 5.4 12.2A7 7 0 0 1 15.4 3.2z" fill="var(--wx-moon)" />
        <template v-else-if="sky === 'cloudy' || sky === 'cloudyNight'">
          <circle v-if="sky === 'cloudy'" cx="16.6" cy="7.4" r="4.2" fill="var(--wx-sun)" />
          <path v-else d="M17.4 2.8a5.6 5.6 0 1 0 4.4 8.6 4.4 4.4 0 1 1-4.4-8.6z" fill="var(--wx-moon)" />
          <path d="M5.6 21h9.8a3.7 3.7 0 0 0 .3-7.4 5.1 5.1 0 0 0-9.8 1.3 3.1 3.1 0 0 0-.3 6.1z" fill="var(--wx-cloud)" stroke="var(--wx-cut)" stroke-width="1.6" />
        </template>
        <path v-else-if="sky === 'overcast'" d="M6.4 19.5h11a4.1 4.1 0 0 0 .4-8.2 5.9 5.9 0 0 0-11.3 1.6 3.4 3.4 0 0 0-.1 6.6z" fill="var(--wx-cloud)" />
        <template v-else>
          <path d="M10 4.5a2 2 0 0 1 4 0v9.2a4.2 4.2 0 1 1-4 0z" fill="none" stroke="var(--wx-cloud)" stroke-width="1.8" />
          <circle cx="12" cy="17.2" r="2.2" fill="var(--heart)" />
        </template>
      </svg>
      <b>{{ temperature }}</b><em v-if="sky">{{ t.condition[sky] }}</em>
    </span>
    <span v-if="humidity" class="wx">
      <svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.2c3.3 4 6 7.3 6 10.5a6 6 0 0 1-12 0c0-3.2 2.7-6.5 6-10.5z" fill="var(--wx-drop)" />
        <path d="M9.3 14.4a2.9 2.9 0 0 0 2.7 2.9" stroke="#fff" stroke-opacity=".7" stroke-width="1.6" fill="none" stroke-linecap="round" />
      </svg>
      <b>{{ humidity }}</b><em>{{ t.humidity }}</em>
    </span>
    <span v-if="wind" class="wx">
      <svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-opacity=".3" stroke-width="1.4" />
        <g v-if="wind.angle != null" :transform="`rotate(${wind.angle} 12 12)`">
          <path d="M12 4.6l3.6 9.4-3.6-2.1-3.6 2.1z" fill="var(--wx-wind)" />
          <path d="M12 11.9v7" stroke="var(--wx-wind)" stroke-width="1.8" stroke-linecap="round" />
        </g>
      </svg>
      <b v-if="wind.speed">{{ wind.speed }}</b><em>{{ [wind.speed ? 'km/h' : null, wind.name].filter(Boolean).join(' · ') }}</em>
    </span>
  </div>
</template>

<style scoped>
.weather {
  --wx-sun: #F5C33B; --wx-moon: #D5DCFF; --wx-cloud: #A3AEC2; --wx-cut: var(--mat-inset); --wx-drop: #4FA8F0; --wx-wind: #5CC8B4;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-left: auto; min-width: 0;
}
:root[data-theme='light'] .weather { --wx-moon: #7C8BD8; --wx-cloud: #8C97AB; --wx-wind: #149E8A; }
.wx { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 6px 12px 6px 9px; border-radius: 14px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); white-space: nowrap; }
.wx-icon { width: 21px; height: 21px; flex: none; }
.wx b { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; }
.wx em { font-size: var(--fs-xs); font-style: normal; }
</style>

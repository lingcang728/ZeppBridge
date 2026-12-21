<script setup lang="ts">
/**
 * 运动时的天气（运动历史摘要的 weatherInfo）：
 * 用手工精绘的彩色层次 SVG（暖金太阳 / 银蓝弯月星芒 / 柔雾云层 / 冰蓝晶莹水滴 / 青碧流线风纹）
 * 搭配紧凑读数，彻底告别玩具圆盘假箭头和死灰单色线；文字说明收进悬停提示，保持低文字占比。
 */
import { computed, useId } from 'vue';
import type { WorkoutWeather } from '../../types';
import { intlLocale } from '../../i18n';
import { speedUnitLabel, temperatureUnitLabel, toSpeed, toTemperature } from '../../lib/units';
import { dewPointC } from '../../lib/workoutSignals';
import { useWeatherText } from './weather.i18n';

const props = defineProps<{ weather: WorkoutWeather }>();
const t = useWeatherText();
const uid = useId();

type Sky = 'clear' | 'clearNight' | 'cloudy' | 'cloudyNight' | 'overcast';
const SKY: Record<number, Sky> = { 3: 'clear', 28: 'clearNight', 0: 'cloudy', 26: 'cloudyNight', 4: 'overcast' };
const sky = computed<Sky | null>(() => (props.weather.condition_code != null ? SKY[props.weather.condition_code] ?? null : null));
const number = (value: number) => value.toLocaleString(intlLocale(), { maximumFractionDigits: 0 });

const temperature = computed(() => {
  if (props.weather.temperature_c == null) return null;
  const shown = number(toTemperature(props.weather.temperature_c));
  const unit = temperatureUnitLabel();
  const text = `${shown}${unit}`;
  const dpC = dewPointC(props.weather.temperature_c, props.weather.humidity_pct);
  const dpText = dpC != null ? t.value.dewPoint(`${number(toTemperature(dpC))}${unit}`) : null;
  const detail = [text, sky.value ? t.value.condition[sky.value] : null, dpText].filter(Boolean).join(' · ');
  return { text, title: detail };
});

const humidity = computed(() => {
  if (props.weather.humidity_pct == null) return null;
  const text = `${number(props.weather.humidity_pct)}%`;
  return { text, title: `${t.value.humidity} ${text}` };
});

const wind = computed(() => {
  const { wind_speed_kmh: speed, wind_direction: direction } = props.weather;
  if (speed == null && !direction) return null;
  const speedText = speed != null ? `${number(toSpeed(speed))} ${speedUnitLabel()}` : null;
  const dirText = direction ? t.value.wind[direction] : null;
  return {
    speed: speedText,
    dir: dirText,
    title: [speedText, dirText].filter(Boolean).join(' · '),
  };
});
</script>

<template>
  <div class="weather" role="group" :aria-label="t.aria">
    <span v-if="temperature" class="wx" :title="temperature.title">
      <svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <radialGradient :id="`${uid}-sun`" cx="38%" cy="35%" r="65%">
            <stop offset="0%" stop-color="var(--wx-sun-hi)" />
            <stop offset="100%" stop-color="var(--wx-sun)" />
          </radialGradient>
          <linearGradient :id="`${uid}-moon`" x1="20%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stop-color="var(--wx-moon-hi)" />
            <stop offset="100%" stop-color="var(--wx-moon)" />
          </linearGradient>
          <linearGradient :id="`${uid}-cloud`" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="var(--wx-cloud-hi)" />
            <stop offset="100%" stop-color="var(--wx-cloud)" />
          </linearGradient>
        </defs>
        <template v-if="sky === 'clear'">
          <circle cx="12" cy="12" r="7.5" fill="var(--wx-sun)" opacity=".16" />
          <circle cx="12" cy="12" r="4.6" :fill="`url(#${uid}-sun)`" />
          <path d="M12 2.4v2.1M12 19.5v2.1M2.4 12h2.1M19.5 12h2.1M5.2 5.2l1.5 1.5M17.3 17.3l1.5 1.5M5.2 18.8l1.5-1.5M17.3 6.7l1.5-1.5" stroke="var(--wx-sun)" stroke-width="1.9" stroke-linecap="round" />
        </template>
        <template v-else-if="sky === 'clearNight'">
          <path d="M16.2 14.9A6.9 6.9 0 0 1 9.1 7.8c0-1.5.5-2.9 1.3-4.1A7.6 7.6 0 1 0 20.3 13.6c-1.2.8-2.6 1.3-4.1 1.3Z" :fill="`url(#${uid}-moon)`" />
          <path d="M17.6 4.2l.55 1.55 1.55.55-1.55.55-.55 1.55-.55-1.55-1.55-.55 1.55-.55Z" fill="var(--wx-star)" />
          <circle cx="14.2" cy="4.4" r=".95" fill="var(--wx-star)" opacity=".8" />
        </template>
        <template v-else-if="sky === 'cloudy'">
          <circle cx="16.4" cy="7.8" r="4.1" :fill="`url(#${uid}-sun)`" />
          <path d="M16.4 1.8v1.3M21.4 7.8h1.3M19.9 4.3l.9-.9M12.9 4.3l-.9-.9" stroke="var(--wx-sun)" stroke-width="1.6" stroke-linecap="round" />
          <path d="M6.1 19.8h10a3.7 3.7 0 0 0 .35-7.38 5.1 5.1 0 0 0-9.75 1.3 3.1 3.1 0 0 0-.6 6.08Z" :fill="`url(#${uid}-cloud)`" />
        </template>
        <template v-else-if="sky === 'cloudyNight'">
          <path d="M18.6 9.8A4.2 4.2 0 0 1 14.3 5.5c0-.9.3-1.8.8-2.5a4.7 4.7 0 1 0 5.9 5.9c-.7.5-1.5.9-2.4.9Z" :fill="`url(#${uid}-moon)`" />
          <circle cx="19.6" cy="4" r=".9" fill="var(--wx-star)" />
          <path d="M5.8 19.8h10a3.6 3.6 0 0 0 .35-7.18 5 5 0 0 0-9.65 1.25 3.1 3.1 0 0 0-.7 5.93Z" :fill="`url(#${uid}-cloud)`" />
        </template>
        <template v-else-if="sky === 'overcast'">
          <path d="M9.8 14.5h8.2a3.1 3.1 0 0 0 .3-6.18 4.2 4.2 0 0 0-8.1 1.05A2.7 2.7 0 0 0 9.8 14.5Z" fill="var(--wx-cloud)" opacity=".65" />
          <path d="M5.8 19.5h10.8a3.8 3.8 0 0 0 .35-7.58 5.3 5.3 0 0 0-10.35 1.38 3.2 3.2 0 0 0-.8 6.2Z" :fill="`url(#${uid}-cloud)`" />
        </template>
        <template v-else>
          <path d="M9.6 4.8a2.4 2.4 0 1 1 4.8 0v8.5a4.2 4.2 0 1 1-4.8 0Z" fill="none" stroke="var(--wx-cloud)" stroke-width="1.7" />
          <path d="M12 10.2v5.4" stroke="var(--heart)" stroke-width="2" stroke-linecap="round" />
          <circle cx="12" cy="16.8" r="2.3" fill="var(--heart)" />
        </template>
      </svg>
      <b>{{ temperature.text }}</b>
    </span>

    <span v-if="humidity" class="wx" :title="humidity.title">
      <svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient :id="`${uid}-drop`" x1="25%" y1="10%" x2="80%" y2="95%">
            <stop offset="0%" stop-color="var(--wx-drop-hi)" />
            <stop offset="100%" stop-color="var(--wx-drop)" />
          </linearGradient>
        </defs>
        <path d="M12 3.1c3.4 4.1 6.1 7.4 6.1 10.6a6.1 6.1 0 0 1-12.2 0C5.9 10.5 8.6 7.2 12 3.1Z" :fill="`url(#${uid}-drop)`" />
        <path d="M9.3 14.2a2.8 2.8 0 0 0 2.5 2.8" fill="none" stroke="#fff" stroke-opacity=".72" stroke-width="1.65" stroke-linecap="round" />
      </svg>
      <b>{{ humidity.text }}</b>
    </span>

    <span v-if="wind" class="wx" :title="wind.title">
      <svg class="wx-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient :id="`${uid}-wind`" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stop-color="var(--wx-wind-lo)" />
            <stop offset="100%" stop-color="var(--wx-wind)" />
          </linearGradient>
        </defs>
        <path d="M3.5 9.2h10.4a2.45 2.45 0 1 0-2.3-3.3" :stroke="`url(#${uid}-wind)`" stroke-width="2" stroke-linecap="round" />
        <path d="M3.5 13.4h14.2a2.55 2.55 0 1 1-2.4 3.45" :stroke="`url(#${uid}-wind)`" stroke-width="2" stroke-linecap="round" />
        <path d="M3.5 17.3h6.4" stroke="var(--wx-wind)" stroke-opacity=".55" stroke-width="1.9" stroke-linecap="round" />
      </svg>
      <b v-if="wind.speed">{{ wind.speed }}</b><em v-if="wind.dir">{{ wind.dir }}</em>
    </span>
  </div>
</template>

<style scoped>
.weather {
  --wx-sun-hi: #FFE066;
  --wx-sun: #F5B82E;
  --wx-moon-hi: #EAEFFF;
  --wx-moon: #8DA4F5;
  --wx-star: #FCD869;
  --wx-cloud-hi: #D8E0EE;
  --wx-cloud: #96A3BA;
  --wx-drop-hi: #7FD1FF;
  --wx-drop: #3390E6;
  --wx-wind-lo: #38B2AC;
  --wx-wind: #6CE0CE;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 14px;
  margin-left: auto;
  min-width: 0;
  color: var(--muted);
}
:root[data-theme='light'] .weather {
  --wx-sun-hi: #F9C938;
  --wx-sun: #E69A12;
  --wx-moon-hi: #8E9FE8;
  --wx-moon: #5A6EC7;
  --wx-star: #E6A614;
  --wx-cloud-hi: #BCC7D8;
  --wx-cloud: #8290A6;
  --wx-drop-hi: #56B4F5;
  --wx-drop: #1E77CC;
  --wx-wind-lo: #1D8F82;
  --wx-wind: #2BB8A5;
}
.wx {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}
.wx + .wx::before {
  content: '·';
  margin-right: 8px;
  color: var(--subtle);
  opacity: .5;
}
.wx-icon { width: 20px; height: 20px; flex: none; }
.wx b { color: var(--ink); font-family: 'Inter', var(--font-sans); font-weight: 650; }
.wx em { color: var(--muted); font-size: var(--fs-xs); font-style: normal; }
</style>

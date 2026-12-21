import { defineMessages, useMessages } from '../../i18n';

/** 运动详情概要卡里的天气一行：气温、天气、湿度、风。风向是风吹来的方向（「西风」= 从西边吹来）。 */
const messages = defineMessages(
  {
    aria: '运动时的天气',
    humidity: '湿度',
    dewPoint: (value: string) => `露点 ${value}`,
    condition: { clear: '晴', clearNight: '晴', cloudy: '多云', cloudyNight: '多云', overcast: '阴' },
    wind: { N: '北风', NE: '东北风', E: '东风', SE: '东南风', S: '南风', SW: '西南风', W: '西风', NW: '西北风' },
  },
  {
    aria: 'Weather during the workout',
    humidity: 'humidity',
    dewPoint: (value: string) => `Dew point ${value}`,
    condition: { clear: 'Clear', clearNight: 'Clear', cloudy: 'Cloudy', cloudyNight: 'Cloudy', overcast: 'Overcast' },
    wind: { N: 'N wind', NE: 'NE wind', E: 'E wind', SE: 'SE wind', S: 'S wind', SW: 'SW wind', W: 'W wind', NW: 'NW wind' },
  },
  {
    aria: 'Tiempo durante el entrenamiento',
    humidity: 'humedad',
    dewPoint: (value: string) => `Punto de rocío ${value}`,
    condition: { clear: 'Despejado', clearNight: 'Despejado', cloudy: 'Nublado', cloudyNight: 'Nublado', overcast: 'Cubierto' },
    wind: { N: 'viento N', NE: 'viento NE', E: 'viento E', SE: 'viento SE', S: 'viento S', SW: 'viento SO', W: 'viento O', NW: 'viento NO' },
  },
  'components/workout/weather',
);

export const useWeatherText = () => useMessages(messages);

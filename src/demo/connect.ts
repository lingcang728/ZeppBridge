/**
 * 演示里的连接状态：`connect=none|official|advanced`，不写就是两条都连。
 * 只连官方时把官方给不了的指标从合成数据里拿掉，首页看到的就是真实的灰态卡。
 */
import type { DemoData } from './dataset';

export type DemoConnect = 'none' | 'official' | 'advanced' | 'both';

export const demoConnect = (): DemoConnect => {
  const value = window.__ZB_DEMO__?.connect;
  return value === 'none' || value === 'official' || value === 'advanced' ? value : 'both';
};

/** 和状态无关的键原样保留，只改「连着哪几条」那几个字段。 */
export const connectStatus = <T extends object>(status: T, connect: DemoConnect): T => ({
  ...status,
  ...(connect === 'both' ? {} : connect === 'advanced' ? { data_source: 'legacy' } : connect === 'official'
    ? { configured: false, auth_state: 'unconfigured', data_source: 'official' }
    : { configured: false, auth_state: 'unconfigured', connection_state: 'unconfigured', data_source: 'none', masked_user_id: undefined }),
});

export const connectData = (data: DemoData, connect: DemoConnect): void => {
  if (connect !== 'official') return;
  for (const name of ['hrv', 'hrv_rmssd', 'sleep_hrv', 'readiness', 'stress', 'spo2', 'training_load', 'vo2max']) {
    if (data.metrics[name]) data.metrics[name] = [];
  }
  data.stress.length = 0;
};

/**
 * 官方授权拿不到、只有「高级数据」才有的日指标（docs/reference/official-api-facts.zh-CN.md §3）。
 * 只连官方时，首页上这几项不是「没有记录」，是缺一条连接：显示成灰态卡，点了去连接。
 * 静息心率、体脂率不在内：前者官方的 PAI 报文里可能有，后者先要有体脂秤。
 */
const ADVANCED_ONLY = new Set(['hrv', 'hrv_rmssd', 'readiness', 'stress', 'spo2', 'training_load', 'vo2max']);

/** 去连接的地方：设置的账号卡。 */
export const CONNECT_ROUTE = '/settings/account';

/** 这一项是不是该显示成灰态：只连了官方授权、官方给不了、本机也确实没有它的数据。 */
export const needsAdvanced = (metric: string, dataSource: string | undefined, hasData: boolean): boolean =>
  dataSource === 'official' && !hasData && ADVANCED_ONLY.has(metric);

import { intlLocale } from '../../i18n';
import { addDays, dateOfDay } from '../../lib/album/workoutAlbum';

/** 一段日子的起止：「12月21日 – 27日」「Dec 21 – 27」。同一个月只写一次月份；不是今年的带上年份。 */
export const daySpan = (first: string, last: string): string => {
  const from = dateOfDay(first);
  const to = dateOfDay(last);
  const year = to.getFullYear() !== new Date().getFullYear();
  // 中文、日文的区间 Intl 只给「12/21 – 12/27」这种数字写法，和界面别处不一样，自己拼。
  if (/^(zh|ja)/.test(intlLocale())) {
    const [y, m, d] = ['年', '月', '日'];
    const head = `${year ? `${from.getFullYear()}${y}` : ''}${from.getMonth() + 1}${m}${from.getDate()}${d}`;
    if (first === last) return head;
    return `${head} – ${from.getMonth() === to.getMonth() ? '' : `${to.getMonth() + 1}${m}`}${to.getDate()}${d}`;
  }
  return new Intl.DateTimeFormat(intlLocale(), { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' as const } : {}) }).formatRange(from, to);
};
export const weekSpan = (monday: string): string => daySpan(monday, addDays(monday, 6));

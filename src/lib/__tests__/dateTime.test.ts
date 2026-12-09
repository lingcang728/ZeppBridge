import { afterEach, describe, expect, it } from 'vitest';
import { displayDateTimeFormatter, parseDisplayDate, regionDateOrder, setDateOrder, setSystemRegion, setTimeFormat } from '../dateTime';
import { formatTime, formatTimeWithPeriod } from '../format';
import { setLocale } from '../../i18n';

afterEach(() => {
  setDateOrder('regional');
  setTimeFormat('regional');
  setLocale('en');
});
describe('local display policy', () => {
  it('keeps a calendar date at local midnight and rejects impossible dates', () => {
    const date = parseDisplayDate('2026-09-12');
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 8, 12, 0]);
    expect(parseDisplayDate('2026-02-30').getTime()).toBeNaN();
  });
  it('uses the same hour cycle for clocks and date/time displays', () => {
    setTimeFormat('24h');
    expect(formatTime(new Date(2026, 8, 12, 0, 15).toISOString())).toBe('00:15');
    setTimeFormat('12h');
    const parts = displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(2026, 8, 12, 13, 15));
    expect(parts.find(p => p.type === 'hour')?.value).toBe('01');
    expect(parts.some(p => p.type === 'dayPeriod')).toBe(true);
  });
  it('sleep axis clocks carry AM/PM unless 24-hour time was chosen', () => {
    const late = new Date(2026, 8, 11, 22, 57).getTime();
    const early = new Date(2026, 8, 12, 0, 19).toISOString();
    setTimeFormat('regional');
    expect(formatTimeWithPeriod(late).replace(/\s/g, ' ')).toBe('10:57 PM');
    expect(formatTimeWithPeriod(early).replace(/\s/g, ' ')).toBe('12:19 AM');
    setLocale('zh');
    expect(formatTimeWithPeriod(late)).toBe('晚上10:57');
    expect(formatTimeWithPeriod(early)).toBe('凌晨0:19');
    expect(formatTimeWithPeriod(new Date(2026, 8, 12, 9, 31).getTime())).toBe('早晨9:31');
    expect(formatTimeWithPeriod(new Date(2026, 8, 12, 12, 5).getTime())).toBe('中午12:05');
    expect(formatTimeWithPeriod(new Date(2026, 8, 12, 23, 40).getTime())).toBe('深夜11:40');
    setTimeFormat('24h');
    expect(formatTimeWithPeriod(late)).toBe('22:57');
    expect(formatTimeWithPeriod('not a time')).toBe('—');
  });
  it('respects explicit date order without moving the date', () => {
    setDateOrder('ymd');
    expect(displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric' }).format(parseDisplayDate('2026-09-12'))).toBe('2026-09-12');
  });
  it('a chosen date order keeps every word in the UI language', () => {
    const wednesday = new Date(2026, 11, 9, 14, 32);
    const overview = { month: 'long', day: 'numeric', weekday: 'long' } as const;
    setLocale('zh');
    setDateOrder('ymd');
    expect(displayDateTimeFormatter(overview).format(wednesday)).toBe('12/09 星期三');
    expect(displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }).format(wednesday)).toBe('2026/12/09 周三');
    setDateOrder('dmy');
    expect(displayDateTimeFormatter(overview).format(wednesday)).toBe('09/12 星期三');
    expect(displayDateTimeFormatter({ dateStyle: 'medium' }).format(wednesday)).toBe('09/12/2026');
    setDateOrder('mdy');
    expect(displayDateTimeFormatter(overview).format(wednesday)).toBe('12/09 星期三');
    expect(displayDateTimeFormatter({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(wednesday))
      .toBe('12/09/2026 14:32');
    setLocale('de');
    setDateOrder('ymd');
    expect(displayDateTimeFormatter(overview).format(wednesday)).toBe('Mittwoch, 12-09');
    expect(displayDateTimeFormatter({ year: 'numeric', month: 'numeric', day: 'numeric' }).format(wednesday)).toBe('2026-12-09');
    setLocale('ko');
    setDateOrder('dmy');
    expect(displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }).format(wednesday)).toBe('09. 12. 2026. (수)');
  });
  it('the formatter follows the date order setting as soon as it changes', () => {
    const wednesday = new Date(2026, 11, 9);
    const numeric = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;
    setLocale('zh');
    const seen = (['ymd', 'dmy', 'mdy'] as const).map((order) => {
      setDateOrder(order);
      return displayDateTimeFormatter(numeric).format(wednesday);
    });
    expect(seen).toEqual(['2026/12/09', '09/12/2026', '12/09/2026']);
  });
  it('weekday names follow the UI language, not the OS language', () => {
    setDateOrder('regional');
    const monday = new Date(2026, 0, 5);
    setLocale('en');
    expect(displayDateTimeFormatter({ weekday: 'long' }).format(monday).toLowerCase()).toContain('monday');
    setLocale('zh');
    expect(displayDateTimeFormatter({ weekday: 'long' }).format(monday)).toMatch(/星期|周一/);
    setLocale('es');
    expect(displayDateTimeFormatter({ weekday: 'long' }).format(monday).toLowerCase()).toContain('lunes');
    setLocale('en');
  });
  it.each([
    ['Europe/London', '2026-03-29T00:30:00Z', '00:30'],
    ['Europe/London', '2026-03-29T01:30:00Z', '02:30'],
    ['Europe/London', '2026-10-25T01:30:00Z', '01:30'],
    ['America/New_York', '2026-03-08T06:30:00Z', '01:30'],
    ['America/New_York', '2026-03-08T07:30:00Z', '03:30'],
    ['Asia/Shanghai', '2026-03-29T01:30:00Z', '09:30'],
  ])('renders absolute timestamps in %s at %s', (timeZone, input, expected) => {
    setTimeFormat('24h');
    expect(displayDateTimeFormatter({ timeZone, hour: '2-digit', minute: '2-digit' }).format(parseDisplayDate(input))).toBe(expected);
  });
});

describe('「跟随系统地区」跟的是操作系统的区域格式', () => {
  afterEach(() => {
    setSystemRegion(null);
    setDateOrder('regional');
    setTimeFormat('regional');
    setLocale('en');
  });
  const day = new Date(2026, 9, 19, 16, 5);
  const numeric = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;
  it('英文界面 + 葡萄牙区域：日/月/年、24 小时制', () => {
    setLocale('en');
    setSystemRegion('pt_PT.UTF-8');
    const date = displayDateTimeFormatter(numeric).format(day);
    expect(date.indexOf('19')).toBeLessThan(date.indexOf('10'));
    expect(displayDateTimeFormatter({ hour: 'numeric', minute: '2-digit' }).format(day)).toBe('16:05');
  });
  it('星期仍跟界面语言', () => {
    setLocale('zh');
    setSystemRegion('de-DE');
    expect(displayDateTimeFormatter({ weekday: 'long' }).format(day)).toMatch(/星期|周一/);
  });
  it('区域和界面语言顺序一样时照旧；探不到区域时退回界面语言', () => {
    setLocale('en');
    setSystemRegion('en-US');
    expect(displayDateTimeFormatter(numeric).format(day)).toBe('10/19/2026');
    setSystemRegion(null);
    expect(displayDateTimeFormatter(numeric).format(day)).toBe('10/19/2026');
  });
  it('手动选的顺序和时制压过系统区域', () => {
    setSystemRegion('pt-PT');
    setDateOrder('mdy');
    setTimeFormat('12h');
    expect(displayDateTimeFormatter(numeric).format(day)).toBe('10/19/2026');
    expect(displayDateTimeFormatter({ hour: 'numeric', minute: '2-digit' }).format(day)).toMatch(/4:05/);
  });
  it('区域格式能识别出顺序', () => {
    expect(regionDateOrder('en-US')).toBe('mdy');
    expect(regionDateOrder('pt-PT')).toBe('dmy');
    expect(regionDateOrder('zh-CN')).toBe('ymd');
  });
});

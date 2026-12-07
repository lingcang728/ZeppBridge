import { expect, it } from 'vitest';
import { tidyStops } from '../tidyStops';

it('句末两个句点收成一个，省略号和句中的点不动', () => {
  const date = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' }).format(new Date(2025, 10, 1));
  expect(date.endsWith('г.')).toBe(true);
  expect(tidyStops(`История только с ${date}. Дозагрузить?`)).toBe(`История только с ${date} Дозагрузить?`);
  expect(tidyStops('39 Min..')).toBe('39 Min.');
  expect(tidyStops('Wait... what')).toBe('Wait... what');
  expect(tidyStops('2025. 11. 1. 까지')).toBe('2025. 11. 1. 까지');
});

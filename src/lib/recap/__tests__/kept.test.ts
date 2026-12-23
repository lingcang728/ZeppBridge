import { expect, it } from 'vitest';
import { parseKept } from '../kept';

it('收进信匣的年份：去重、新的在前，坏内容当作没有', () => {
  expect(parseKept('[2025,2026,2025]')).toEqual([2026, 2025]);
  expect(parseKept('[2026,"2025",null,-1]')).toEqual([2026]);
  expect([parseKept(null), parseKept('{'), parseKept('{"a":1}')]).toEqual([[], [], []]);
});

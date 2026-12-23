import { describe, expect, it } from 'vitest';
import { FOCUS_CHOICES, areasForChoice, focusChoiceOf, normalizeAreas } from '../focusAreas';

describe('normalizeAreas', () => {
  it('只留认识的区块、去重、保持点选顺序', () => {
    expect(normalizeAreas(['training', 'sleep', 'training', 'daily', 'nonsense', 3])).toEqual(['training', 'sleep', 'daily']);
  });

  it('不是数组就当没选', () => {
    expect(normalizeAreas(null)).toEqual([]);
    expect(normalizeAreas('sleep')).toEqual([]);
    expect(normalizeAreas(undefined)).toEqual([]);
  });
});

describe('focus slider choice', () => {
  it('单选一个区块就停在那一格，其余都是「均衡」', () => {
    expect(focusChoiceOf(['sleep'])).toBe('sleep');
    expect(focusChoiceOf([])).toBe('all');
    expect(focusChoiceOf(['sleep', 'training'])).toBe('all');
    expect(focusChoiceOf(['nonsense'])).toBe('all');
  });

  it('「均衡」写回空集合，其余写回单个区块', () => {
    expect(areasForChoice('all')).toEqual([]);
    expect(areasForChoice('training')).toEqual(['training']);
    expect(FOCUS_CHOICES[0]).toBe('all');
  });
});

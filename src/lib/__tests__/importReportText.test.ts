import { describe, expect, it } from 'vitest';
import { importReportText } from '../importReportText';

const words = {
  added: (n: number) => `added ${n}`,
  nothingNew: 'nothing',
  duplicates: (n: number) => `dup ${n}`,
  unreadable: (n: number) => `bad ${n}`,
};
const report = (added: number, duplicates = 0, unreadable = 0) =>
  ({ batch_id: null, added, duplicates, unreadable });

describe('importReportText', () => {
  it('says nothing new only when no workout came in', () => {
    expect(importReportText(report(0, 3), words)).toBe('nothing · dup 3');
    expect(importReportText(report(2, 1, 4), words)).toBe('added 2 · dup 1 · bad 4');
  });
});

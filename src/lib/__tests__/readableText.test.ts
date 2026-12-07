import { describe, expect, it } from 'vitest';
import { sentencesOf } from '../readableText';

describe('sentencesOf', () => {
  it('splits Chinese text at sentence ends and turns a trailing semicolon into a full stop', () => {
    expect(sentencesOf('选备份：读里面的运动（心率、轨迹。暂停），同一次只留一条；再补进心率。导入记录可以撤销。')).toEqual([
      '选备份：读里面的运动（心率、轨迹。暂停），同一次只留一条。',
      '再补进心率。',
      '导入记录可以撤销。',
    ]);
  });

  it('splits Latin text only where a space follows, keeping decimals and versions intact', () => {
    expect(sentencesOf('Uses v3.4 data at 1.5x speed. Nothing is sent; it stays here! Done')).toEqual([
      'Uses v3.4 data at 1.5x speed.',
      'Nothing is sent.',
      'It stays here!',
      'Done',
    ]);
  });

  it('keeps one sentence as is', () => {
    expect(sentencesOf('Just one line')).toEqual(['Just one line']);
  });
});

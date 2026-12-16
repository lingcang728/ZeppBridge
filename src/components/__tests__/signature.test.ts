import { describe, expect, it } from 'vitest';
import outlines from '../../assets/signature/signatures.json';
import { authorSignature, SIGNATURE_SIZES, signatureScript } from '../signature/signature';

describe('作者签名', () => {
  it('占位比例和轮廓数据的宽高一致：数据晚到也不跳版', () => {
    for (const script of ['zh', 'en'] as const) {
      expect(outlines[script].width).toBe(SIGNATURE_SIZES[script].width);
      expect(outlines[script].height).toBe(SIGNATURE_SIZES[script].height);
      expect(outlines[script].name).toBe(SIGNATURE_SIZES[script].name);
      expect(outlines[script].d.startsWith('M')).toBe(true);
    }
  });

  it('只有简体、繁体中文写「凌苍」', () => {
    expect(signatureScript('zh')).toBe('zh');
    expect(signatureScript('zh-TW')).toBe('zh');
    for (const locale of ['en', 'es', 'ja', 'ko', 'de']) expect(signatureScript(locale)).toBe('en');
  });

  it('信末只有作者本人的落款换成手写签名', () => {
    expect(authorSignature('凌苍')).toBe('zh');
    expect(authorSignature('Lingcang')).toBe('en');
    expect(authorSignature('LingCang')).toBe('en');
    expect(authorSignature('The author')).toBeNull();
    expect(authorSignature(null)).toBeNull();
  });
});

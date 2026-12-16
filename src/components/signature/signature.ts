/** 手写签名用哪一枚、多大比例。和 assets/signature/signatures.json 的宽高对齐（有测试盯着）。 */
export type SignatureScript = 'zh' | 'en';

export const SIGNATURE_SIZES: Record<SignatureScript, { name: string; width: number; height: number }> = {
  en: { name: 'LingCang', width: 1246, height: 461 },
  zh: { name: '凌苍', width: 873, height: 480 },
};

/** 简体、繁体中文写「凌苍」，其余语言写 LingCang。 */
export const signatureScript = (locale: string): SignatureScript => (locale === 'zh' || locale === 'zh-TW' ? 'zh' : 'en');

/** 信末的落款是作者本人时换成手写签名；别的署名照旧排文字。 */
export const authorSignature = (signature: string | null): SignatureScript | null => {
  const name = signature?.trim();
  if (!name) return null;
  if (name === '凌苍') return 'zh';
  return /^ling\s?cang$/i.test(name) ? 'en' : null;
};

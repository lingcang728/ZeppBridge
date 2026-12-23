/** 把一句话切成一个个能单独落下的词。标点跟着前一个词，不会单独掉到行首；空格留在词的后面。 */
export const phrasesOf = (text: string, locale: string): string[] => {
  const words: string[] = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)) {
    if (isWordLike || !words.length) words.push(segment); else words[words.length - 1] += segment;
  }
  return words;
};

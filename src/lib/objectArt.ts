/**
 * 实物图（杯子、饭菜、哑铃……）的地址表。图由 scripts/assets/build-object-art.py 生成：
 * 透明 WebP、192 或 320px、不带投影。只有真正显示出来的那几张会被下载。
 */
const modules = import.meta.glob('../assets/objects/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;

/* 地址补成绝对的：相对地址在 `/devices/:id` 这种两段式路由下会指错目录。 */
const absolute = (source: string): string => {
  try {
    return new URL(source, import.meta.url).href;
  } catch {
    return source;
  }
};

export const OBJECT_ART: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(modules).map(([path, source]) => [path.replace(/^.*\/|\.webp$/g, ''), absolute(source)])),
);

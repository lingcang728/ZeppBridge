/** 手机相册里的 HEIC / HEIF。系统自己解得开就不走这里（见 photo.ts 的 openImage）。 */

/** 文件头第 4 字节起是 `ftyp`，后面四个字母说是哪一种。 */
export const isHeic = async (file: Blob): Promise<boolean> => {
  const head = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer());
  return /^ftyp(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(head);
};

export const decodeHeic = async (file: Blob): Promise<ImageBitmap> => {
  const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
  try {
    const bytes = await file.arrayBuffer();
    const made = await new Promise<{ width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> } | null>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = reject;
      worker.postMessage(bytes, [bytes]);
    });
    if (!made) throw new Error('heic');
    return await createImageBitmap(new ImageData(made.pixels, made.width, made.height));
  } finally {
    worker.terminate();
  }
};

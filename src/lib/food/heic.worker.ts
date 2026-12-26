/** 解一张 HEIC：libheif 编成的 WebAssembly，随应用带着，不联网。占内存又要跑几百毫秒，放在 Worker 里，用完就关。 */
import loadHeif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    const heif = await loadHeif();
    const picture = new heif.HeifDecoder().decode(new Uint8Array(data))[0]!;
    const width = picture.get_width();
    const height = picture.get_height();
    const pixels = new Uint8ClampedArray(width * height * 4);
    const done = await new Promise<unknown>((resolve) => { picture.display({ data: pixels, width, height }, resolve); });
    if (!done) throw new Error('heic');
    postMessage({ width, height, pixels }, { transfer: [pixels.buffer] });
  } catch {
    postMessage(null);
  }
};

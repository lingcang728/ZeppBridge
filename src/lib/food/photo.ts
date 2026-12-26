/**
 * 用户选的截图或照片：裁好、缩小、压成两份（256 的缩略图和长边 1280 的核对图）。
 *
 * 重新编码本身就丢掉了拍摄地点这些元数据，后端存之前还会再去一遍。原图不保存。
 */
import type { FoodPhotoInput } from '../../types/food';
import type { Luma } from './barcode';
import { decodeHeic, isHeic } from './heic';

/** 选照片的图标（24 格线稿）：电脑上是挑一张图，不是拍照，不用相机。 */
export const PHOTO_ICON = 'M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9 8.4a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M4.4 17.6l4.4-4 3 2.6 3.4-3.2 4.5 4.2';

/** 裁哪一块，按原图的比例（0–1）。 */
export interface CropBox { x: number; y: number; w: number; h: number }
export const FULL_BOX: CropBox = { x: 0, y: 0, w: 1, h: 1 };

/** 和后端 core::storage::food_photos 的上限一致。 */
const THUMB = { edge: 256, bytes: 200 * 1024 };
const REVIEW = { edge: 1280, bytes: 2 * 1024 * 1024 };
const DECODE_EDGE = 1400;

/** 读不了的文件抛 `err.food.photo`。 */
const unreadable = () => Object.assign(new Error('err.food.photo'), { code: 'err.food.photo' });

export const openImage = async (file: Blob): Promise<ImageBitmap> => {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // 手机拍的多半是 HEIC，Windows 和 Linux 的网页引擎不认。
    if (await isHeic(file)) return decodeHeic(file).catch(() => { throw unreadable(); });
    throw unreadable();
  }
};

/** 剪贴板或拖进来的东西里第一张图。Windows 不给 HEIC 报类型，看后缀。 */
export const imageIn = (transfer: DataTransfer | null): File | null =>
  [...(transfer?.files ?? [])].find((file) => file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name)) ?? null;

const draw = (image: ImageBitmap, box: CropBox, edge: number): HTMLCanvasElement => {
  const width = Math.max(1, box.w * image.width);
  const height = Math.max(1, box.h * image.height);
  const scale = Math.min(1, edge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw unreadable();
  // 透明的截图垫白底：退回 JPEG 时不会变黑。
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, box.x * image.width, box.y * image.height, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => { if (blob) resolve(blob); else reject(unreadable()); }, type, quality);
  });

const within = async (canvas: HTMLCanvasElement, type: string, limit: number): Promise<Blob> => {
  for (const quality of [0.86, 0.74, 0.6, 0.42]) {
    const blob = await encode(canvas, type, quality);
    if (blob.size <= limit) return blob;
  }
  throw unreadable();
};

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
};

export interface PackedPhoto { input: FoodPhotoInput; preview: Blob }

export const packPhoto = async (image: ImageBitmap, box: CropBox): Promise<PackedPhoto> => {
  const thumb = draw(image, box, THUMB.edge);
  const review = draw(image, box, REVIEW.edge);
  // macOS 的 WebKit 编不出 WebP，toBlob 会悄悄给 PNG：那就两份都用 JPEG（一批里格式要一样）。
  const webp = (await encode(thumb, 'image/webp', 0.8)).type === 'image/webp';
  const type = webp ? 'image/webp' : 'image/jpeg';
  const small = await within(thumb, type, THUMB.bytes);
  const large = await within(review, type, REVIEW.bytes);
  return { input: { thumb: await toBase64(small), review: await toBase64(large) }, preview: large };
};

/** 后端给的 base64 图变成可以放进 `<img>` 的地址；用完要 `URL.revokeObjectURL`。 */
export const photoUrl = (photo: { mime: string; data: string }): string => {
  const raw = atob(photo.data);
  return URL.createObjectURL(new Blob([Uint8Array.from(raw, (char) => char.charCodeAt(0))], { type: photo.mime }));
};

/** 给条码识别用的灰度图。 */
export const lumaOf = (image: ImageBitmap): Luma => {
  const canvas = draw(image, FULL_BOX, DECODE_EDGE);
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
  const luma = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4]! * 299 + data[i * 4 + 1]! * 587 + data[i * 4 + 2]! * 114) / 1000;
  return { width: canvas.width, height: canvas.height, data: luma };
};

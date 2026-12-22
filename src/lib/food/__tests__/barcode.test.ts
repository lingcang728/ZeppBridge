import { describe, expect, it } from 'vitest';
import { decodeBarcode, validBarcode, type Luma } from '../barcode';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((code) => [...code].map((bit) => (bit === '1' ? '0' : '1')).join(''));
const G = R.map((code) => [...code].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

const bars = (code: string): string => {
  const digits = [...code].map(Number);
  if (digits.length === 8) {
    return `101${digits.slice(0, 4).map((d) => L[d]).join('')}01010${digits.slice(4).map((d) => R[d]).join('')}101`;
  }
  const parity = PARITY[digits[0]!]!;
  const left = digits.slice(1, 7).map((d, i) => (parity[i] === 'L' ? L : G)[d]).join('');
  return `101${left}01010${digits.slice(7).map((d) => R[d]).join('')}101`;
};

/** 画一张条码：每个模块 `module` 像素宽，边缘糊一点、光照从左到右渐暗、加一点噪声。 */
const paint = (code: string, module: number, turn: 0 | 90 | 180 = 0): Luma => {
  const pattern = bars(code);
  const width = Math.round((pattern.length + 24) * module) + 40;
  const height = 90;
  const ink = (x: number) => pattern[Math.floor((x - 20) / module - 12)] === '1';
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let dark = 0;
      for (let s = 0; s < 8; s++) if (y > 10 && y < 80 && ink(x - 0.5 + s / 4)) dark++;
      const light = 235 - 70 * x / width;
      data[y * width + x] = light - (light - 40) * dark / 8 + ((x * 7 + y * 13) % 9);
    }
  }
  if (turn === 180) return { width, height, data: data.reverse() };
  if (turn === 90) {
    const turned = new Uint8Array(data.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) turned[x * height + y] = data[y * width + x]!;
    return { width: height, height: width, data: turned };
  }
  return { width, height, data };
};

describe('barcode', () => {
  it('checks length and check digit', () => {
    expect(['4006381333931', '036000291452', '96385074'].every(validBarcode)).toBe(true);
    expect(['4006381333932', '40063813339', 'abc', ''].some(validBarcode)).toBe(false);
  });

  it.each(['4006381333931', '0036000291452', '9780201379624', '96385074'])('reads %s at several sizes', (code) => {
    for (const module of [1.7, 2.3, 4]) expect(decodeBarcode(paint(code, module))).toBe(code);
  });

  it('reads one photographed upside down or sideways', () => {
    expect(decodeBarcode(paint('4006381333931', 3, 180))).toBe('4006381333931');
    expect(decodeBarcode(paint('4006381333931', 3, 90))).toBe('4006381333931');
  });

  it('finds nothing in stripes, noise or a blank wall', () => {
    const image = (pixel: (x: number, y: number) => number): Luma => {
      const data = new Uint8Array(400 * 100);
      for (let i = 0; i < data.length; i++) data[i] = pixel(i % 400, Math.floor(i / 400));
      return { width: 400, height: 100, data };
    };
    expect(decodeBarcode(image(() => 200))).toBeNull();
    expect(decodeBarcode(image((x) => (Math.floor(x / 4) % 2 ? 30 : 220)))).toBeNull();
    let seed = 7;
    expect(decodeBarcode(image(() => { seed = seed * 16807 % 2147483647; return seed % 256; }))).toBeNull();
  });
});

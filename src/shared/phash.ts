// Perceptual hash (dHash, 64 bits) used by the auditor to spot the same photo
// reused for different lots. Pure functions; the canvas part lives in
// src/lib/photo.ts.

export const DHASH_W = 9;
export const DHASH_H = 8;

/**
 * gray: DHASH_W x DHASH_H luminance values (row-major).
 * Bit = 1 when a pixel is brighter than its right neighbour. Returns 16 hex chars.
 */
export function dhashFromGray(gray: ArrayLike<number>): string {
  if (gray.length !== DHASH_W * DHASH_H) throw new Error(`Expected ${DHASH_W * DHASH_H} values`);
  let hex = '';
  let nibble = 0;
  let bits = 0;
  for (let y = 0; y < DHASH_H; y++) {
    for (let x = 0; x < DHASH_W - 1; x++) {
      const left = gray[y * DHASH_W + x];
      const right = gray[y * DHASH_W + x + 1];
      nibble = (nibble << 1) | (left > right ? 1 : 0);
      bits++;
      if (bits === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bits = 0;
      }
    }
  }
  return hex;
}

/** Number of differing bits between two 16-hex-char hashes (0 = identical). */
export function hammingDistance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

/** RGBA pixel data -> luminance array (Rec. 601). */
export function rgbaToGray(rgba: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < rgba.length; i += 4) out.push(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  return out;
}

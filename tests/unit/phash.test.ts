import { describe, expect, it } from 'vitest';
import { dhashFromGray, hammingDistance, rgbaToGray, DHASH_H, DHASH_W } from '../../src/shared/phash';

const grid = (f: (x: number, y: number) => number) =>
  Array.from({ length: DHASH_W * DHASH_H }, (_, i) => f(i % DHASH_W, Math.floor(i / DHASH_W)));

describe('dHash perceptual hash', () => {
  it('is 16 hex chars (64 bits)', () => {
    expect(dhashFromGray(grid((x) => x * 10))).toMatch(/^[0-9a-f]{16}$/);
  });

  it('a left-to-right brightening gradient gives all zeros; darkening gives all ones', () => {
    expect(dhashFromGray(grid((x) => x * 10))).toBe('0000000000000000');
    expect(dhashFromGray(grid((x) => 255 - x * 10))).toBe('ffffffffffffffff');
  });

  it('ignores uniform brightness changes (same photo, different exposure)', () => {
    const base = grid((x, y) => ((x * 37 + y * 91) % 200));
    const brighter = base.map((v) => v + 40);
    expect(dhashFromGray(brighter)).toBe(dhashFromGray(base));
  });

  it('hamming distance counts differing bits', () => {
    expect(hammingDistance('0000000000000000', '0000000000000000')).toBe(0);
    expect(hammingDistance('0000000000000000', 'ffffffffffffffff')).toBe(64);
    expect(hammingDistance('0000000000000001', '0000000000000003')).toBe(1);
  });

  it('rejects the wrong number of pixels', () => {
    expect(() => dhashFromGray([1, 2, 3])).toThrow();
  });

  it('converts RGBA to luminance', () => {
    expect(rgbaToGray([255, 255, 255, 255, 0, 0, 0, 255]).map(Math.round)).toEqual([255, 0]);
  });
});

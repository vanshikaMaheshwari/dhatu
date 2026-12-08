import { describe, expect, it } from 'vitest';
import { readExifGps } from '../../src/shared/exif-gps';

/** A minimal JPEG: SOI, APP1 Exif with IFD0 -> GPS IFD, then SOS. */
function jpegWithGps(lat: [number, number, number], latRef: string, lng: [number, number, number], lngRef: string, le = true) {
  const tiff: number[] = [];
  const w16 = (x: number) => (le ? tiff.push(x & 0xff, x >> 8) : tiff.push(x >> 8, x & 0xff));
  const w32 = (x: number) => (le ? tiff.push(x & 0xff, (x >> 8) & 0xff, (x >> 16) & 0xff, x >>> 24)
                                 : tiff.push(x >>> 24, (x >> 16) & 0xff, (x >> 8) & 0xff, x & 0xff));
  const entry = (tag: number, type: number, count: number, value: number | string) => {
    w16(tag); w16(type); w32(count);
    if (typeof value === 'string') tiff.push(value.charCodeAt(0), 0, 0, 0);
    else w32(value);
  };
  // header
  tiff.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d])); w16(42); w32(8);
  // IFD0 at 8: one entry (GPS pointer), next IFD = 0
  w16(1); entry(0x8825, 4, 1, 26); w32(0);
  // GPS IFD at 26: 4 entries, rationals after it
  const ratBase = 26 + 2 + 4 * 12 + 4;
  w16(4);
  entry(1, 2, 2, latRef);
  entry(2, 5, 3, ratBase);
  entry(3, 2, 2, lngRef);
  entry(4, 5, 3, ratBase + 24);
  w32(0);
  for (const x of [...lat, ...lng]) { w32(Math.round(x * 100)); w32(100); }

  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2]).buffer;
}

describe('readExifGps', () => {
  it('reads degrees/minutes/seconds (little endian)', () => {
    const p = readExifGps(jpegWithGps([28, 40, 12.72], 'N', [77, 16, 6.6], 'E'))!;
    expect(p.lat).toBeCloseTo(28.6702, 4);
    expect(p.lng).toBeCloseTo(77.2685, 4);
  });

  it('handles big endian and southern/western references', () => {
    const p = readExifGps(jpegWithGps([33, 52, 0], 'S', [151, 12, 36], 'W', false))!;
    expect(p.lat).toBeCloseTo(-33.8667, 4);
    expect(p.lng).toBeCloseTo(-151.21, 2);
  });

  it('returns null for non-JPEGs, missing GPS and garbage', () => {
    expect(readExifGps(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull();
    expect(readExifGps(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer)).toBeNull();
    expect(readExifGps(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]).buffer)).toBeNull();
    expect(readExifGps(new ArrayBuffer(0))).toBeNull();
  });
});

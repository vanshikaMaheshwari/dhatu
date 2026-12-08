// Reads only the GPS position from a JPEG's EXIF block. Citizen-report photos
// are re-encoded (all EXIF stripped) before upload; the location is kept as
// separate report fields. This lets a photo's own GPS stand in when the
// phone's location is off. Pure and unit-tested; never throws.

export interface GpsPoint {
  lat: number;
  lng: number;
}

export function readExifGps(buf: ArrayBuffer): GpsPoint | null {
  try {
    const v = new DataView(buf);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
    let off = 2;
    while (off + 4 <= v.byteLength) {
      const marker = v.getUint16(off);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null; // start of image data
      const size = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return fromTiff(v, off + 10); // "Exif"
      off += 2 + size;
    }
    return null;
  } catch {
    return null;
  }
}

function fromTiff(v: DataView, tiff: number): GpsPoint | null {
  const le = v.getUint16(tiff) === 0x4949; // "II" little endian, "MM" big endian
  const u16 = (o: number) => v.getUint16(tiff + o, le);
  const u32 = (o: number) => v.getUint32(tiff + o, le);
  if (u16(2) !== 42) return null;

  const findTag = (ifd: number, tag: number) => {
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === tag) return e;
    }
    return -1;
  };

  const gpsPtr = findTag(u32(4), 0x8825);
  if (gpsPtr < 0) return null;
  const gps = u32(gpsPtr + 8);

  const ref = (tag: number) => {
    const e = findTag(gps, tag);
    return e < 0 ? null : String.fromCharCode(v.getUint8(tiff + e + 8));
  };
  const dms = (tag: number) => {
    const e = findTag(gps, tag);
    if (e < 0 || u16(e + 2) !== 5 || u32(e + 4) !== 3) return null; // 3 x RATIONAL
    const p = u32(e + 8);
    const r = (k: number) => {
      const den = u32(p + k * 8 + 4);
      return den === 0 ? 0 : u32(p + k * 8) / den;
    };
    return r(0) + r(1) / 60 + r(2) / 3600;
  };

  const lat = dms(2);
  const lng = dms(4);
  if (lat === null || lng === null || (lat === 0 && lng === 0)) return null;
  const point = { lat: ref(1) === 'S' ? -lat : lat, lng: ref(3) === 'W' ? -lng : lng };
  if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return null;
  return point;
}

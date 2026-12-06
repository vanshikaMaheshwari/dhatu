// Browser photo processing for lots:
//  - re-encode through a canvas: strips ALL EXIF metadata (camera, GPS, owner)
//    and shrinks the image for cheap data plans;
//  - SHA-256 of the exact uploaded bytes (part of the tamper-evident record);
//  - 64-bit perceptual hash for duplicate-photo checks.
import { DHASH_H, DHASH_W, dhashFromGray, rgbaToGray } from '../shared/phash';

export interface ProcessedPhoto {
  blob: Blob;
  sha256: string;
  phash: string;
  previewUrl: string;
}

const MAX_SIDE = 1280;

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall back to <img> below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function sha256OfBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function processPhoto(file: Blob): Promise<ProcessedPhoto> {
  const img = await loadBitmap(file);
  const w0 = img.width;
  const h0 = img.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.8),
  );

  const small = document.createElement('canvas');
  small.width = DHASH_W;
  small.height = DHASH_H;
  const sctx = small.getContext('2d')!;
  sctx.drawImage(canvas, 0, 0, DHASH_W, DHASH_H);
  const phash = dhashFromGray(rgbaToGray(sctx.getImageData(0, 0, DHASH_W, DHASH_H).data));

  if ('close' in img) img.close();
  return { blob, sha256: await sha256OfBlob(blob), phash, previewUrl: URL.createObjectURL(blob) };
}

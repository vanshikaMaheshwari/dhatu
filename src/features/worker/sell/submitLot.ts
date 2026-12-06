// Uploads the (EXIF-stripped) photos and creates the lot through the
// create_lot() database function, which recomputes the fair price and route
// and appends the lot to the worker's tamper-evident chain.
import { db } from '../../../lib/supabase';
import type { Draft } from './draft';

export interface CreatedLot {
  id: string;
  record_hash: string;
  fair_estimate_inr: number;
  pricing_method: 'resale' | 'scrap';
  route: 'reuse' | 'repair' | 'refurbish' | 'recycle';
  is_hazardous: boolean;
  checklist_complete: boolean;
}

export interface Coords {
  lat: number;
  lng: number;
}

export async function submitLot(userId: string, d: Draft, coords: Coords | null, live: boolean): Promise<CreatedLot> {
  const sb = db();
  const photos: { path: string; sha256: string; phash: string; kind: 'main' | 'label' }[] = [];
  for (const [p, kind] of [[d.photo, 'main'], [d.labelPhoto, 'label']] as const) {
    if (!p) continue;
    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    const up = await sb.storage.from('lot-photos').upload(path, p.blob, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw up.error;
    photos.push({ path, sha256: p.sha256, phash: p.phash, kind });
  }

  const { data, error } = await sb.rpc('create_lot', {
    p: {
      category: d.category,
      // Model ids only exist in live reference data; bundled fallback sends the name only.
      model_id: live && d.modelKey ? Number(d.modelKey) : null,
      model_text: d.modelText || null,
      is_working: d.isWorking === true,
      is_repairable: d.isRepairable === true,
      condition: d.condition,
      weight_kg: d.weightKg,
      quantity: d.quantity,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      checklist: d.checklist,
      photos,
    },
  });
  if (error) throw error;
  return data as CreatedLot;
}

/** Best-effort location; resolves null if denied, unavailable or slow. */
export function getCoords(timeoutMs = 8000): Promise<Coords | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

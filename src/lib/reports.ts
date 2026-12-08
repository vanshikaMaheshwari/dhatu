// Citizen reports of e-waste burning or dumping (public, no login) and the
// officer's actions on them.
import { db } from './supabase';
import { processPhoto } from './photo';
import { readExifGps, type GpsPoint } from '../shared/exif-gps';

export type ReportKind = 'burning' | 'dumping';

export interface CitizenReport {
  id: string;
  kind: ReportKind;
  lat: number;
  lng: number;
  ward_id: string | null;
  photo_path: string | null;
  note: string | null;
  status: 'open' | 'action_taken';
  action_note: string | null;
  acted_at: string | null;
  created_at: string;
}

/** A random id kept in this browser; only used for rate limiting when the IP is unknown. */
export function clientId(): string {
  const KEY = 'dhatu-client-id';
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export interface PreparedPhoto {
  blob: Blob;
  previewUrl: string;
  /** GPS read from the original photo before EXIF was stripped, if any. */
  gps: GpsPoint | null;
}

/** Strips all EXIF (canvas re-encode); keeps only the location, as separate data. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const gps = readExifGps(await file.arrayBuffer());
  const p = await processPhoto(file);
  return { blob: p.blob, previewUrl: p.previewUrl, gps };
}

export async function submitReport(r: { kind: ReportKind; lat: number; lng: number; note: string; photo: Blob | null }) {
  let path: string | null = null;
  if (r.photo) {
    path = `reports/${crypto.randomUUID()}.jpg`;
    const up = await db().storage.from('report-photos').upload(path, r.photo, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw up.error;
  }
  const { data, error } = await db().rpc('submit_citizen_report', {
    p_kind: r.kind, p_lat: r.lat, p_lng: r.lng, p_note: r.note.trim() || null, p_photo_path: path, p_client_id: clientId(),
  });
  if (error) throw error;
  return data as { id: string; ref: string; ward_id: string | null };
}

export async function listReports(): Promise<CitizenReport[]> {
  const { data, error } = await db()
    .from('citizen_reports')
    .select('id, kind, lat, lng, ward_id, photo_path, note, status, action_note, acted_at, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((r) => ({ ...r, lat: Number(r.lat), lng: Number(r.lng) })) as CitizenReport[];
}

export async function markActionTaken(id: string, note: string) {
  const { error } = await db().rpc('mark_report_action', { p_report_id: id, p_note: note });
  if (error) throw error;
}

export async function reportPhotoUrl(path: string): Promise<string> {
  const { data, error } = await db().storage.from('report-photos').createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

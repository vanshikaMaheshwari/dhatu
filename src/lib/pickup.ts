// Client wrappers for 20261225000100_pickup.sql. Only the seller and the buyer
// of a sold lot can read or change its pickup; the server enforces this.
import { db } from './supabase';

export type SlotPart = 'morning' | 'evening';

export interface Pickup {
  lot_id: string;
  status: 'none' | 'scheduled' | 'collected';
  lat: number | null;
  lng: number | null;
  landmark: string | null;
  slot_date: string | null;
  slot_part: SlotPart | null;
  collected_at: string | null;
  updated_at: string | null;
  ward_name: string | null;
  ward_lat: number | null;
  ward_lng: number | null;
  role: 'seller' | 'buyer';
  other_name: string | null;
  other_phone: string | null;
}

export interface BuyerPickup extends Pickup {
  category: string;
  weight_kg: number;
  receipt_no: string | null;
  sold_at: string;
}

export interface PickupInput {
  lat: number | null;
  lng: number | null;
  landmark: string;
  slotDate: string;
  slotPart: SlotPart;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw error;
  return data as T;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const norm = <P extends Pickup>(p: P): P => ({
  ...p, lat: num(p.lat), lng: num(p.lng), ward_lat: num(p.ward_lat), ward_lng: num(p.ward_lng),
});

export const lotPickup = async (lotId: string) => norm(await call<Pickup>('lot_pickup', { p_lot_id: lotId }));

export const myPickups = async () =>
  (await call<BuyerPickup[]>('my_pickups', {})).map((p) => norm({ ...p, weight_kg: Number(p.weight_kg) }));

export const setLotPickup = async (lotId: string, i: PickupInput) =>
  norm(await call<Pickup>('set_lot_pickup', {
    p_lot_id: lotId, p_lat: i.lat, p_lng: i.lng, p_landmark: i.landmark,
    p_slot_date: i.slotDate, p_slot_part: i.slotPart,
  }));

export const markPickupCollected = async (lotId: string) =>
  norm(await call<Pickup>('mark_pickup_collected', { p_lot_id: lotId }));

/** The three slot choices offered to the worker, as IST calendar dates. */
export function slotChoices(now = new Date()): { key: string; date: string; part: SlotPart; day: 'today' | 'tomorrow' }[] {
  const ist = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  const today = ist(now);
  const tomorrow = ist(new Date(now.getTime() + 86_400_000));
  return [
    { key: 'today-evening', date: today, part: 'evening', day: 'today' },
    { key: 'tomorrow-morning', date: tomorrow, part: 'morning', day: 'tomorrow' },
    { key: 'tomorrow-evening', date: tomorrow, part: 'evening', day: 'tomorrow' },
  ];
}

/** Map links that work on any phone (Google Maps app or browser; OSM fallback). */
export const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * WhatsApp link. With a phone it opens that chat; without one it opens
 * WhatsApp's contact picker with the text, so no number is ever invented.
 */
export function whatsappUrl(text: string, phone?: string | null): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const to = digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

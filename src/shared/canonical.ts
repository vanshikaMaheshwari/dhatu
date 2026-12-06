// Canonical JSON for a lot's tamper-evident record.
// MUST stay byte-identical to public.lot_canonical_json() in
// supabase/migrations/20261207000300_functions.sql (tests/db/parity.test.ts checks this).
//
// Rules: keys sorted alphabetically, no whitespace, decimals as fixed-scale
// strings (money 2 dp, weight 3 dp, coordinates 6 dp), timestamps ISO-8601 UTC
// with milliseconds, integers and booleans as JSON literals, missing values null.

export interface LotRecordFields {
  id: string;
  seller_id: string;
  category: string;
  model_text: string | null;
  is_working: boolean;
  is_hazardous: boolean;
  quantity: number | string;
  weight_kg: number | string;
  fair_estimate_inr: number | string;
  route: string;
  lat: number | string | null;
  lng: number | string | null;
  ward_id: string | null;
  created_at: string | Date;
  chain_seq: number | string;
}

const fixed = (v: number | string, digits: number): string => Number(v).toFixed(digits);
const str = (v: string | null): string => (v === null || v === undefined ? 'null' : JSON.stringify(v));
const dec = (v: number | string | null, digits: number): string =>
  v === null || v === undefined ? 'null' : JSON.stringify(fixed(v, digits));
const int = (v: number | string): string => String(Math.trunc(Number(v)));

export function canonicalLotJson(l: LotRecordFields): string {
  return (
    '{' +
    `"category":${str(l.category)}` +
    `,"chain_seq":${int(l.chain_seq)}` +
    `,"created_at":${JSON.stringify(new Date(l.created_at).toISOString())}` +
    `,"fair_estimate_inr":${dec(l.fair_estimate_inr, 2)}` +
    `,"id":${str(l.id)}` +
    `,"is_hazardous":${l.is_hazardous ? 'true' : 'false'}` +
    `,"is_working":${l.is_working ? 'true' : 'false'}` +
    `,"lat":${dec(l.lat, 6)}` +
    `,"lng":${dec(l.lng, 6)}` +
    `,"model_text":${str(l.model_text)}` +
    `,"quantity":${int(l.quantity)}` +
    `,"route":${str(l.route)}` +
    `,"seller_id":${str(l.seller_id)}` +
    `,"ward_id":${str(l.ward_id)}` +
    `,"weight_kg":${dec(l.weight_kg, 3)}` +
    '}'
  );
}

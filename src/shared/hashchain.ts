// Tamper-evident record: each lot stores
//   record_hash = SHA-256( prev_hash + canonical_json(lot) + photo_sha256s joined )
// Each seller has their own chain, starting from GENESIS. Anyone holding the
// records can recompute the chain; any edit to a past lot breaks it.
import { canonicalLotJson, type LotRecordFields } from './canonical';

export const GENESIS_HASH = '0'.repeat(64);

export interface ChainedLot extends LotRecordFields {
  photo_sha256: string[];
  prev_hash: string | null;
  record_hash: string | null;
}

export type BreakReason = 'sequence_gap' | 'prev_link' | 'hash_mismatch';

export interface ChainResult {
  ok: boolean;
  checked: number;
  broken?: { lotId: string; chainSeq: number; reason: BreakReason };
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function recordPreimage(lot: ChainedLot, prevHash: string): string {
  return prevHash + canonicalLotJson(lot) + lot.photo_sha256.join('');
}

export async function computeRecordHash(lot: ChainedLot, prevHash: string): Promise<string> {
  return sha256Hex(recordPreimage(lot, prevHash));
}

/** Verifies ONE seller's chain. Lots may be passed in any order. */
export async function verifyChain(lots: ChainedLot[]): Promise<ChainResult> {
  const sorted = [...lots].sort((a, b) => Number(a.chain_seq) - Number(b.chain_seq));
  let prev = GENESIS_HASH;
  for (let i = 0; i < sorted.length; i++) {
    const lot = sorted[i];
    const seq = Number(lot.chain_seq);
    if (seq !== i + 1) return { ok: false, checked: i, broken: { lotId: lot.id, chainSeq: seq, reason: 'sequence_gap' } };
    if (lot.prev_hash !== prev) return { ok: false, checked: i, broken: { lotId: lot.id, chainSeq: seq, reason: 'prev_link' } };
    const recomputed = await computeRecordHash(lot, prev);
    if (recomputed !== lot.record_hash) {
      return { ok: false, checked: i, broken: { lotId: lot.id, chainSeq: seq, reason: 'hash_mismatch' } };
    }
    prev = recomputed;
  }
  return { ok: true, checked: sorted.length };
}

/** Verifies every seller's chain in a mixed list of lots. */
export async function verifyAllChains(lots: ChainedLot[]): Promise<Map<string, ChainResult>> {
  const bySeller = new Map<string, ChainedLot[]>();
  for (const l of lots) bySeller.set(l.seller_id, [...(bySeller.get(l.seller_id) ?? []), l]);
  const results = new Map<string, ChainResult>();
  for (const [seller, list] of bySeller) results.set(seller, await verifyChain(list));
  return results;
}

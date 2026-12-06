import { describe, expect, it } from 'vitest';
import { canonicalLotJson } from '../../src/shared/canonical';
import { computeRecordHash, GENESIS_HASH, verifyChain, type ChainedLot } from '../../src/shared/hashchain';

const seller = '11111111-1111-1111-1111-111111111111';

function lot(seq: number, over: Partial<ChainedLot> = {}): ChainedLot {
  return {
    id: `00000000-0000-0000-0000-00000000000${seq}`,
    seller_id: seller,
    category: 'cable',
    model_text: 'Cables and wires',
    is_working: false,
    is_hazardous: false,
    quantity: 1,
    weight_kg: 12.5,
    fair_estimate_inr: 2636,
    route: 'recycle',
    lat: 28.6702,
    lng: 77.2685,
    ward_id: 'seelampur',
    created_at: `2026-12-0${seq}T10:00:00.123Z`,
    chain_seq: seq,
    photo_sha256: ['a'.repeat(64)],
    prev_hash: null,
    record_hash: null,
    ...over,
  };
}

async function buildChain(n: number): Promise<ChainedLot[]> {
  const out: ChainedLot[] = [];
  let prev = GENESIS_HASH;
  for (let i = 1; i <= n; i++) {
    const l = lot(i);
    l.prev_hash = prev;
    l.record_hash = await computeRecordHash(l, prev);
    prev = l.record_hash;
    out.push(l);
  }
  return out;
}

describe('canonical JSON', () => {
  it('has sorted keys, no whitespace and fixed-scale decimals', () => {
    expect(canonicalLotJson(lot(1))).toBe(
      '{"category":"cable","chain_seq":1,"created_at":"2026-12-01T10:00:00.123Z","fair_estimate_inr":"2636.00",' +
        '"id":"00000000-0000-0000-0000-000000000001","is_hazardous":false,"is_working":false,"lat":"28.670200",' +
        '"lng":"77.268500","model_text":"Cables and wires","quantity":1,"route":"recycle",' +
        '"seller_id":"11111111-1111-1111-1111-111111111111","ward_id":"seelampur","weight_kg":"12.500"}',
    );
  });

  it('gives the same output for numbers and numeric strings (as returned by the API)', () => {
    const a = canonicalLotJson(lot(1));
    const b = canonicalLotJson(lot(1, { weight_kg: '12.500', fair_estimate_inr: '2636.00', lat: '28.670200', lng: '77.268500' }));
    expect(b).toBe(a);
  });

  it('writes nulls and escapes text', () => {
    const s = canonicalLotJson(lot(1, { lat: null, lng: null, ward_id: null, model_text: 'Nokia "105" \\ पुराना' }));
    expect(s).toContain('"lat":null,"lng":null');
    expect(s).toContain('"model_text":"Nokia \\"105\\" \\\\ पुराना"');
    expect(s).toContain('"ward_id":null');
  });
});

describe('verifyChain', () => {
  it('accepts an untouched chain (in any order)', async () => {
    const chain = await buildChain(3);
    expect(await verifyChain([chain[2], chain[0], chain[1]])).toEqual({ ok: true, checked: 3 });
  });

  it('detects an edited past lot', async () => {
    const chain = await buildChain(3);
    chain[1].weight_kg = 125; // someone inflates the weight afterwards
    const r = await verifyChain(chain);
    expect(r.ok).toBe(false);
    expect(r.broken).toMatchObject({ chainSeq: 2, reason: 'hash_mismatch' });
  });

  it('detects a swapped photo', async () => {
    const chain = await buildChain(2);
    chain[0].photo_sha256 = ['b'.repeat(64)];
    expect((await verifyChain(chain)).broken).toMatchObject({ chainSeq: 1, reason: 'hash_mismatch' });
  });

  it('detects a deleted lot in the middle', async () => {
    const chain = await buildChain(3);
    const r = await verifyChain([chain[0], chain[2]]);
    expect(r.broken).toMatchObject({ chainSeq: 3, reason: 'sequence_gap' });
  });

  it('detects a rewritten record whose hash was recomputed but not re-linked', async () => {
    const chain = await buildChain(3);
    chain[1].weight_kg = 125;
    chain[1].record_hash = await computeRecordHash(chain[1], chain[1].prev_hash!);
    const r = await verifyChain(chain);
    expect(r.broken).toMatchObject({ chainSeq: 3, reason: 'prev_link' });
  });
});

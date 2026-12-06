import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, expectPgError, type SeededDb } from './harness';
import { verifyChain, type ChainedLot } from '../../src/shared/hashchain';

let s: SeededDb;
const W = 'worker.demo@dhatu.test';
const AUDITOR = 'auditor.demo@dhatu.test';

beforeAll(async () => {
  s = await createSeededDb();
});

const lotCols = `id, seller_id, category, model_text, is_working, is_hazardous, quantity, weight_kg,
  fair_estimate_inr, route, lat, lng, ward_id, created_at, chain_seq, photo_sha256, prev_hash, record_hash`;

async function myLots(email: string) {
  return (await s.db.query<ChainedLot>(`select ${lotCols} from lots where seller_id = $1`, [s.ids[email]])).rows;
}

describe('demo reset on login', () => {
  it('removes lots a demo worker created and keeps their chain valid', async () => {
    const worker = s.ids[W];
    const before = await myLots(W);
    await as(s.db, 'authenticated', worker, (tx) =>
      tx.query('select create_lot($1::jsonb)', [JSON.stringify({ category: 'charger', is_working: true, weight_kg: 1.2, quantity: 6 })]));
    expect((await myLots(W)).length).toBe(before.length + 1);

    await as(s.db, 'authenticated', worker, (tx) => tx.query('select reset_demo_data()'));
    const after = await myLots(W);
    expect(after.length).toBe(before.length);
    expect(await verifyChain(after)).toMatchObject({ ok: true });

    // The next lot continues the chain from the seeded tail.
    const r = await as(s.db, 'authenticated', worker, (tx) =>
      tx.query<{ r: { id: string } }>('select create_lot($1::jsonb) r', [JSON.stringify({ category: 'cable', is_working: false, weight_kg: 3 })]));
    const seq = await s.db.query<{ chain_seq: string }>('select chain_seq from lots where id = $1', [r[0].r.id]);
    expect(Number(seq.rows[0].chain_seq)).toBe(before.length + 1);
    expect(await verifyChain(await myLots(W))).toMatchObject({ ok: true });
  });

  it('restores price tables a demo auditor edited', async () => {
    await as(s.db, 'authenticated', s.ids[AUDITOR], (tx) =>
      tx.query(`update material_rates set inr_per_kg = 1 where material = 'copper'`));
    await as(s.db, 'authenticated', s.ids[AUDITOR], (tx) => tx.query('select reset_demo_data()'));
    const r = await s.db.query<{ v: string }>(`select inr_per_kg v from material_rates where material = 'copper'`);
    expect(Number(r.rows[0].v)).toBe(720);
  });

  it('is refused for non-demo accounts', async () => {
    await expectPgError(
      as(s.db, 'authenticated', s.ids['worker01@seed.dhatu.test'], (tx) => tx.query('select reset_demo_data()')),
      'DH007');
  });
});

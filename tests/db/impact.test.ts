// Milestone 4: impact ESTIMATES on the server. SQL lot_impact() == TS
// computeImpact(), every lot gets a snapshot, worker_impact() totals only
// count sold lots, and the unburnt-cable bonus is in the server's estimate.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, type SeededDb } from './harness';
import { computeImpact, impactTablesFromRows, type ImpactTables } from '../../src/shared/impact';
import type { Route } from '../../src/shared/pricing';

let s: SeededDb;
let tables: ImpactTables;
let worker: string;
let recycler: string;

type Row = Record<string, unknown>;
const superq = async <R = Row>(sql: string, params: unknown[] = []) => (await s.db.query<R>(sql, params)).rows;
const rpc = (user: string, sql: string, params: unknown[] = []) =>
  as(s.db, 'authenticated', user, async (tx) => (await tx.query<{ r: Row }>(`select ${sql} r`, params))[0]?.r);

const num = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' && v ? num(v as Row) : typeof v === 'string' && !Number.isNaN(Number(v)) ? Number(v) : v]));

beforeAll(async () => {
  s = await createSeededDb();
  worker = s.ids['worker.demo@dhatu.test'];
  recycler = s.ids['recycler.demo@dhatu.test'];
  tables = impactTablesFromRows({
    composition: await superq('select category, material, kg_per_kg from composition'),
    impact_factors: await superq('select material, co2e_kg_per_kg from impact_factors'),
    app_settings: await superq('select key, value from app_settings'),
  });
});

describe('impact: SQL lot_impact() == TS computeImpact()', () => {
  it('agrees across categories, routes, weights and quantities', async () => {
    const cats = (await superq<{ slug: string }>('select slug from categories order by slug')).map((c) => c.slug);
    const routes: Route[] = ['reuse', 'repair', 'refurbish', 'recycle'];
    let n = 0;
    for (const cat of cats) {
      for (const route of routes) {
        for (const [kg, qty] of [[0.173, 1], [2.5, 3], [17.25, 1], [0.001, 1]] as const) {
          const [r] = await superq<{ i: Row }>('select lot_impact($1, $2::lot_route, $3, $4) i', [cat, route, kg, qty]);
          const ts = computeImpact({ category: cat, route, weightKg: kg, quantity: qty }, tables);
          expect({ cat, route, kg, qty, ...num(r.i) }).toEqual({ cat, route, kg, qty, ...ts });
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(100);
  });
});

describe('impact snapshots', () => {
  it('every seeded lot has an ESTIMATE snapshot', async () => {
    const [r] = await superq<{ missing: number; total: number }>(
      `select count(*) filter (where impact is null or impact ->> 'label' <> 'ESTIMATE')::int missing, count(*)::int total from lots`);
    expect(r.total).toBeGreaterThan(50);
    expect(r.missing).toBe(0);
  });

  it('create_lot stores the snapshot and the server estimate includes the cable bonus', async () => {
    const lot = await rpc(worker, 'create_lot($1::jsonb)', [JSON.stringify({ category: 'cable', is_working: false, weight_kg: 10, lat: 28.67, lng: 77.27 })]);
    // 10 kg x (0.4 x 720 + 0.6 x 22) x 0.7 = 2108.4 + 10 kg x Rs 15 = 2258
    expect(Number(lot!.fair_estimate_inr)).toBe(2258);
    const [row] = await superq<{ impact: Row; cable_unburnt_kg: string }>('select impact, cable_unburnt_kg from lots where id = $1', [lot!.id]);
    expect(num(row.impact)).toMatchObject({ basis: 'recycle', materials_kg: 10, co2e_kg: 17.2, cable_unburnt_kg: 10 });
  });

  it('clients cannot write impact directly', async () => {
    await expect(as(s.db, 'authenticated', worker, (tx) =>
      tx.query(`update lots set impact = '{"co2e_kg": 99999}' where seller_id = $1`, [worker]))).rejects.toThrow();
  });
});

describe('worker_impact()', () => {
  it('counts only sold/refurbished lots, and matches the stored snapshots', async () => {
    const r = num((await rpc(worker, 'worker_impact()'))!) as Row;
    const [expected] = await superq<Row>(
      `select count(*)::int lots_sold, coalesce(sum(final_price_inr), 0)::float8 earnings,
              coalesce(round(sum((impact ->> 'co2e_kg')::numeric), 2), 0)::float8 co2e,
              coalesce(round(sum((impact ->> 'cable_unburnt_kg')::numeric), 3), 0)::float8 cable
       from lots where seller_id = $1 and status in ('sold', 'refurbished')`, [worker]);
    expect(r.label).toBe('ESTIMATE');
    expect(r.lots_sold).toBe(expected.lots_sold);
    expect(r.earnings_inr).toBe(expected.earnings);
    expect(r.co2e_kg).toBe(expected.co2e);
    expect(r.cable_unburnt_kg).toBe(expected.cable);
    expect(Number(r.lots_sold)).toBeGreaterThan(0); // the demo worker's screen looks alive
  });

  it('a sale adds the lot to the totals; a listed lot does not count', async () => {
    const before = num((await rpc(worker, 'worker_impact()'))!) as Row;
    const lot = await rpc(worker, 'create_lot($1::jsonb)', [JSON.stringify({ category: 'cable', is_working: false, weight_kg: 4 })]);
    const listed = num((await rpc(worker, 'worker_impact()'))!) as Row;
    expect(listed.cable_unburnt_kg).toBe(before.cable_unburnt_kg);
    expect(listed.lots_listed).toBe(Number(before.lots_listed) + 1);

    const bid = await rpc(recycler, 'place_bid($1, $2)', [lot!.id, Number(lot!.fair_estimate_inr)]);
    await rpc(worker, 'accept_bid($1)', [bid!.id]);
    const after = num((await rpc(worker, 'worker_impact()'))!) as Row;
    expect(after.lots_sold).toBe(Number(before.lots_sold) + 1);
    expect(after.cable_unburnt_kg).toBeCloseTo(Number(before.cable_unburnt_kg) + 4, 3);
    expect(after.earnings_inr).toBeCloseTo(Number(before.earnings_inr) + Number(lot!.fair_estimate_inr), 2);
  });

  it('is private: anonymous callers cannot run it, and a user only sees their own totals', async () => {
    await expect(as(s.db, 'anon', null, (tx) => tx.query('select worker_impact()'))).rejects.toThrow();
    const mine = num((await rpc(recycler, 'worker_impact()'))!) as Row;
    expect(mine.lots_sold).toBe(0);
  });

  it('the trade receipt carries the impact snapshot', async () => {
    const [sold] = await superq<{ id: string }>(`select id from lots where seller_id = $1 and status = 'sold' limit 1`, [worker]);
    const r = await rpc(worker, 'trade_receipt($1)', [sold.id]);
    expect((r!.impact as Row).label).toBe('ESTIMATE');
  });
});

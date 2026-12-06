// Milestone 3: bidding with the server-side 80% floor, accepting an offer,
// the fallback buyer, receipts and the EPR export, run against the real
// migrations with RLS.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, expectPgError, type SeededDb } from './harness';

let s: SeededDb;
let worker: string;        // demo worker
let otherWorker: string;
let recycler: string;      // demo recycler: approved, accepts batteries
let noBattery: string;     // approved, no batteries
let pending: string;       // not yet approved
let fallback: string;      // approved fallback buyer
let refurb: string;        // approved refurbisher
let officer: string;

beforeAll(async () => {
  s = await createSeededDb();
  worker = s.ids['worker.demo@dhatu.test'];
  otherWorker = s.ids['worker01@seed.dhatu.test'];
  recycler = s.ids['recycler.demo@dhatu.test'];
  noBattery = s.ids['recycler01@seed.dhatu.test'];
  pending = s.ids['recycler04@seed.dhatu.test'];
  fallback = s.ids['recycler03@seed.dhatu.test'];
  refurb = s.ids['refurb01@seed.dhatu.test'];
  officer = s.ids['officer.demo@dhatu.test'];
});

type Row = Record<string, unknown>;
const rpc = (user: string, sql: string, params: unknown[] = []) =>
  as(s.db, 'authenticated', user, async (tx) => (await tx.query<{ r: Row }>(`select ${sql} r`, params))[0]?.r);
const superq = async <R = Row>(sql: string, params: unknown[] = []) => (await s.db.query<R>(sql, params)).rows;

/** A fresh listed lot by `seller`; ageMinutes moves listed_at into the past. */
async function newLot(p: Row, ageMinutes = 0, seller = worker): Promise<{ id: string; fair: number }> {
  const r = await rpc(seller, 'create_lot($1::jsonb)', [JSON.stringify({ is_working: false, ...p })]);
  if (ageMinutes) await superq(`update lots set listed_at = now() - make_interval(mins => $2) where id = $1`, [r!.id, ageMinutes]);
  return { id: r!.id as string, fair: Number(r!.fair_estimate_inr) };
}

const bid = (user: string, lot: string, amount: number) => rpc(user, 'place_bid($1, $2)', [lot, amount]);

describe('place_bid: the 80% floor is enforced on the server', () => {
  it('rejects a bid below 80% of the fair estimate and accepts one exactly at the floor', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 10 });
    const floor = Math.ceil(lot.fair * 0.8);
    await expectPgError(bid(recycler, lot.id, floor - 1), 'DH001');
    await expectPgError(bid(recycler, lot.id, -5), 'DH001');
    const r = await bid(recycler, lot.id, floor);
    expect(r).toMatchObject({ amount_inr: floor, min_bid_inr: floor });
  });

  it('uses the configured ratio (auditors can tune it)', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 10 });
    await superq(`update app_settings set value = '0.9' where key = 'min_bid_ratio'`);
    try {
      await expectPgError(bid(recycler, lot.id, Math.ceil(lot.fair * 0.85)), 'DH001');
    } finally {
      await superq(`update app_settings set value = '0.8' where key = 'min_bid_ratio'`);
    }
  });

  it('a second bid by the same buyer updates their single active bid', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 12 });
    const floor = Math.ceil(lot.fair * 0.8);
    await bid(recycler, lot.id, floor);
    await bid(recycler, lot.id, floor + 50);
    const rows = await superq<{ amount_inr: string }>(`select amount_inr from bids where lot_id = $1 and status = 'active'`, [lot.id]);
    expect(rows.map((r) => Number(r.amount_inr))).toEqual([floor + 50]);
  });

  it('only approved recyclers/refurbishers can bid', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 5 });
    const ok = Math.ceil(lot.fair);
    await expectPgError(bid(pending, lot.id, ok), 'DH002');
    await expectPgError(bid(otherWorker, lot.id, ok), 'DH004');
    await expectPgError(bid(officer, lot.id, ok), 'DH004');
    await expectPgError(
      as(s.db, 'anon', null, (tx) => tx.query('select place_bid($1, $2)', [lot.id, ok])),
      /42501|permission denied/,
    );
  });

  it('battery lots are hidden from recyclers that do not accept batteries', async () => {
    const lot = await newLot({ category: 'battery_li', weight_kg: 2, quantity: 10 });
    await expectPgError(bid(noBattery, lot.id, Math.ceil(lot.fair)), 'DH003');
    const seen = await as(s.db, 'authenticated', noBattery, (tx) => tx.query('select id from lots where id = $1', [lot.id]));
    expect(seen).toEqual([]);
    expect(await bid(recycler, lot.id, Math.ceil(lot.fair))).toBeTruthy();
  });

  it('working devices go to refurbishers first; recyclers wait for the priority window', async () => {
    const lot = await newLot({ category: 'charger', is_working: true, condition: 'good', weight_kg: 0.5, quantity: 3 });
    await expectPgError(bid(recycler, lot.id, Math.ceil(lot.fair)), 'DH003');
    expect(await bid(refurb, lot.id, Math.ceil(lot.fair))).toBeTruthy();
    await superq(`update lots set listed_at = now() - interval '2 hours' where id = $1`, [lot.id]);
    expect(await bid(recycler, lot.id, Math.ceil(lot.fair))).toBeTruthy();
  });

  it('clients cannot write bids directly', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 5 });
    await expectPgError(
      as(s.db, 'authenticated', recycler, (tx) =>
        tx.query('insert into bids (lot_id, recycler_id, amount_inr) values ($1, $2, 1)', [lot.id, recycler])),
      /42501|permission denied/,
    );
  });
});

describe('accept_bid', () => {
  it('sells to the chosen buyer, rejects the others, writes a trade and keeps the record hash valid', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 20 });
    const floor = Math.ceil(lot.fair * 0.8);
    await bid(noBattery, lot.id, floor + 10);
    const best = await bid(recycler, lot.id, floor + 100);
    const hashBefore = (await superq<{ record_hash: string }>('select record_hash from lots where id = $1', [lot.id]))[0].record_hash;

    const sale = await rpc(worker, 'accept_bid($1)', [best!.id]);
    expect(sale).toMatchObject({ lot_id: lot.id, price_inr: floor + 100, method: 'bid' });
    expect(String(sale!.receipt_no)).toMatch(/^DH-\d{6}-[0-9A-F]{6}$/);

    const l = (await superq<Row>('select status, buyer_id, final_price_inr, record_hash, prev_hash from lots where id = $1', [lot.id]))[0];
    expect(l).toMatchObject({ status: 'sold', buyer_id: recycler, record_hash: hashBefore });
    expect(Number(l.final_price_inr)).toBe(floor + 100);
    const recomputed = (await superq<{ h: string }>('select lot_record_hash(l, l.prev_hash) h from lots l where id = $1', [lot.id]))[0].h;
    expect(recomputed).toBe(hashBefore);

    const statuses = await superq<{ recycler_id: string; status: string }>('select recycler_id, status from bids where lot_id = $1 order by status', [lot.id]);
    expect(statuses).toEqual([{ recycler_id: recycler, status: 'accepted' }, { recycler_id: noBattery, status: 'rejected' }]);
  });

  it('only the seller can accept, and only once', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 9 });
    const b = await bid(recycler, lot.id, Math.ceil(lot.fair));
    await expectPgError(rpc(otherWorker, 'accept_bid($1)', [b!.id]), 'DH004');
    await expectPgError(rpc(recycler, 'accept_bid($1)', [b!.id]), 'DH004');
    await rpc(worker, 'accept_bid($1)', [b!.id]);
    await expectPgError(rpc(worker, 'accept_bid($1)', [b!.id]), 'DH003');
    await expectPgError(bid(noBattery, lot.id, Math.ceil(lot.fair) + 1), 'DH003');
  });

  it('a withdrawn bid cannot be accepted', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 7 });
    const b = await bid(recycler, lot.id, Math.ceil(lot.fair));
    await rpc(recycler, 'withdraw_bid($1)', [lot.id]);
    await expectPgError(rpc(worker, 'accept_bid($1)', [b!.id]), 'DH003');
  });
});

describe('fallback buyer', () => {
  it('is offered only after the configured time with no bids, at the floor price', async () => {
    const fresh = await newLot({ category: 'cable', weight_kg: 6 });
    const early = await rpc(worker, 'lot_offers($1)', [fresh.id]);
    expect(early).toMatchObject({ bids: [], fallback: { available: false, price_inr: Math.ceil(fresh.fair * 0.8) } });
    await expectPgError(rpc(worker, 'accept_fallback($1)', [fresh.id]), 'DH003');

    const old = await newLot({ category: 'cable', weight_kg: 6 }, 45);
    const later = await rpc(worker, 'lot_offers($1)', [old.id]);
    expect(later).toMatchObject({ fallback: { available: true, org_name: 'Metro Fallback Aggregators (sample)' } });
    const sale = await rpc(worker, 'accept_fallback($1)', [old.id]);
    expect(sale).toMatchObject({ method: 'fallback', price_inr: Math.ceil(old.fair * 0.8) });
    const buyer = (await superq<{ buyer_id: string }>('select buyer_id from lots where id = $1', [old.id]))[0].buyer_id;
    expect(buyer).toBe(fallback);
  });

  it('is not offered once a real bid exists', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 6 }, 45);
    await bid(recycler, lot.id, Math.ceil(lot.fair));
    const o = await rpc(worker, 'lot_offers($1)', [lot.id]);
    expect(o).toMatchObject({ fallback: null });
    expect((o!.bids as Row[])[0]).toMatchObject({ org_name: 'Yamuna Green Recyclers (demo)' });
    await expectPgError(rpc(worker, 'accept_fallback($1)', [lot.id]), 'DH003');
  });

  it('respects the configurable wait', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 6 }, 10);
    await superq(`update app_settings set value = '5' where key = 'fallback_after_minutes'`);
    try {
      expect(await rpc(worker, 'lot_offers($1)', [lot.id])).toMatchObject({ fallback: { available: true } });
    } finally {
      await superq(`update app_settings set value = '30' where key = 'fallback_after_minutes'`);
    }
  });

  it('offers are private to the seller', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 6 });
    await expectPgError(rpc(otherWorker, 'lot_offers($1)', [lot.id]), 'DH004');
    await expectPgError(rpc(recycler, 'lot_offers($1)', [lot.id]), 'DH004');
  });
});

describe('receipts and EPR export', () => {
  it('receipt data is available to the seller and buyer only', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 11, lat: 28.6705, lng: 77.269 });
    const b = await bid(recycler, lot.id, Math.ceil(lot.fair));
    await rpc(worker, 'accept_bid($1)', [b!.id]);
    const forSeller = await rpc(worker, 'trade_receipt($1)', [lot.id]);
    expect(forSeller).toMatchObject({ buyer_name: 'Yamuna Green Recyclers (demo)', buyer_reg_no: 'CPCB-EWM-DEMO-0001', ward_name: 'Seelampur' });
    expect(await rpc(recycler, 'trade_receipt($1)', [lot.id])).toMatchObject({ receipt_no: forSeller!.receipt_no });
    await expectPgError(rpc(noBattery, 'trade_receipt($1)', [lot.id]), 'DH004');
    await expectPgError(rpc(officer, 'trade_receipt($1)', [lot.id]), 'DH004');
  });

  it('EPR export lists only the caller\'s purchases, with hash, seller ID and location', async () => {
    const rows = await as(s.db, 'authenticated', recycler, (tx) => tx.query<Row>('select * from epr_purchases()'));
    expect(rows.length).toBeGreaterThan(0);
    const own = await superq<{ n: string }>('select count(*) n from trades where buyer_id = $1', [recycler]);
    expect(rows.length).toBe(Number(own[0].n));
    for (const r of rows) {
      expect(r.lot_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.seller_id).toBeTruthy();
      expect(r.purchase_date).toBeTruthy();
    }
    await expectPgError(as(s.db, 'authenticated', worker, (tx) => tx.query('select * from epr_purchases()')), 'DH004');
  });
});

describe('demo reset after trading', () => {
  it('undoes the demo worker\'s sales and the demo recycler\'s bids', async () => {
    const lot = await newLot({ category: 'cable', weight_kg: 4 });
    const b = await bid(recycler, lot.id, Math.ceil(lot.fair));
    await rpc(worker, 'accept_bid($1)', [b!.id]);
    await rpc(worker, 'reset_demo_data()');
    expect(await superq('select 1 from lots where id = $1', [lot.id])).toEqual([]);
    expect(await superq('select 1 from trades where lot_id = $1', [lot.id])).toEqual([]);

    // A seeded lot from another worker that the demo recycler bids on returns to its seeded state.
    const seeded = (await superq<{ id: string; fair_estimate_inr: string }>(
      `select id, fair_estimate_inr from lots where is_seed and status = 'listed' and route = 'recycle' and seller_id <> $1 limit 1`, [worker]))[0];
    const before = await superq('select id, status, amount_inr from bids where lot_id = $1 order by id', [seeded.id]);
    await bid(recycler, seeded.id, Math.ceil(Number(seeded.fair_estimate_inr) * 1.5));
    await rpc(recycler, 'reset_demo_data()');
    expect(await superq('select id, status, amount_inr from bids where lot_id = $1 order by id', [seeded.id])).toEqual(before);
  });
});

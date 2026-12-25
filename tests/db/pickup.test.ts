// Pickup after a sale: only the seller and the buyer see the pin, landmark and
// slot; the pin is cleared once collected; demo reset removes pickups.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, expectPgError, type SeededDb } from './harness';

let s: SeededDb;
let worker: string;
let otherWorker: string;
let recycler: string;
let otherRecycler: string;
let officer: string;

beforeAll(async () => {
  s = await createSeededDb();
  worker = s.ids['worker.demo@dhatu.test'];
  otherWorker = s.ids['worker01@seed.dhatu.test'];
  recycler = s.ids['recycler.demo@dhatu.test'];
  otherRecycler = s.ids['recycler01@seed.dhatu.test'];
  officer = s.ids['officer.demo@dhatu.test'];
});

type Row = Record<string, unknown>;
const rpc = (user: string, sql: string, params: unknown[] = []) =>
  as(s.db, 'authenticated', user, async (tx) => (await tx.query<{ r: Row }>(`select ${sql} r`, params))[0]?.r);
const superq = async <R = Row>(sql: string, params: unknown[] = []) => (await s.db.query<R>(sql, params)).rows;

const today = async () =>
  (await superq<{ d: string }>(`select to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') d`))[0].d;

async function listedLot(): Promise<string> {
  const r = await rpc(worker, 'create_lot($1::jsonb)', [JSON.stringify({ category: 'cable', weight_kg: 6, is_working: false })]);
  return r!.id as string;
}

async function soldLot(): Promise<string> {
  const id = await listedLot();
  const fair = Number((await superq<{ f: string }>('select fair_estimate_inr f from lots where id = $1', [id]))[0].f);
  const b = await rpc(recycler, 'place_bid($1, $2)', [id, Math.ceil(fair)]);
  await rpc(worker, 'accept_bid($1)', [b!.id]);
  return id;
}

const setPickup = (user: string, lot: string, o: Partial<{ lat: number | null; lng: number | null; landmark: string; date: string; part: string }> = {}) =>
  today().then((d) =>
    rpc(user, 'set_lot_pickup($1, $2, $3, $4, $5::date, $6)', [
      lot, o.lat === undefined ? 28.6712 : o.lat, o.lng === undefined ? 77.2702 : o.lng,
      o.landmark ?? 'Near metro gate 2, blue shutter', o.date ?? d, o.part ?? 'evening',
    ]));

describe('set_lot_pickup', () => {
  it('the seller sets a pin, landmark and slot; the buyer sees them', async () => {
    const lot = await soldLot();
    const mine = await setPickup(worker, lot);
    expect(mine).toMatchObject({ status: 'scheduled', role: 'seller', landmark: 'Near metro gate 2, blue shutter', slot_part: 'evening' });

    const theirs = await rpc(recycler, 'lot_pickup($1)', [lot]);
    expect(theirs).toMatchObject({ status: 'scheduled', role: 'buyer', landmark: 'Near metro gate 2, blue shutter' });
    expect(Number(theirs!.lat)).toBeCloseTo(28.6712, 4);
  });

  it('works without GPS (landmark + ward only) and can be changed before collection', async () => {
    const lot = await soldLot();
    const r = await setPickup(worker, lot, { lat: null, lng: null, landmark: '  Shop 14,   Seelampur market ', part: 'morning' });
    expect(r).toMatchObject({ lat: null, lng: null, landmark: 'Shop 14, Seelampur market', slot_part: 'morning' });
    const again = await setPickup(worker, lot, { landmark: 'Gali 3, near the temple' });
    expect(again).toMatchObject({ landmark: 'Gali 3, near the temple', slot_part: 'evening' });
  });

  it('rejects bad input, places outside Delhi, unsold lots and other people', async () => {
    const lot = await soldLot();
    await expectPgError(setPickup(worker, lot, { landmark: 'ab' }), 'DH005');
    await expectPgError(setPickup(worker, lot, { part: 'night' }), 'DH005');
    await expectPgError(setPickup(worker, lot, { date: '2020-01-01' }), 'DH005');
    await expectPgError(setPickup(worker, lot, { lat: 28.6, lng: null }), 'DH005');
    await expectPgError(setPickup(worker, lot, { lat: 19.07, lng: 72.87 }), 'DH009');
    await expectPgError(setPickup(otherWorker, lot), 'DH004');
    await expectPgError(setPickup(recycler, lot), 'DH004');
    await expectPgError(setPickup(worker, await listedLot()), 'DH003');
  });
});

describe('who can see a pickup', () => {
  it('other bidders, other workers and the city officer cannot', async () => {
    const lot = await soldLot();
    await setPickup(worker, lot);
    for (const u of [otherRecycler, otherWorker, officer]) {
      await expectPgError(rpc(u, 'lot_pickup($1)', [lot]), 'DH004');
    }
  });

  it('no direct table access and no anonymous calls', async () => {
    await expectPgError(
      as(s.db, 'authenticated', worker, (tx) => tx.query('select * from lot_pickups')),
      /42501|permission denied/,
    );
    await expectPgError(
      as(s.db, 'anon', null, (tx) => tx.query('select lot_pickup($1)', ['00000000-0000-0000-0000-000000000000'])),
      /42501|permission denied/,
    );
  });

  it('a listed lot has no pickup to read', async () => {
    await expectPgError(rpc(worker, 'lot_pickup($1)', [await listedLot()]), 'DH004');
  });
});

describe('collection', () => {
  it('only the buyer marks it collected; the pin and landmark are then cleared and locked', async () => {
    const lot = await soldLot();
    await setPickup(worker, lot);
    await expectPgError(rpc(worker, 'mark_pickup_collected($1)', [lot]), 'DH004');
    const r = await rpc(recycler, 'mark_pickup_collected($1)', [lot]);
    expect(r).toMatchObject({ status: 'collected', lat: null, lng: null, landmark: null });
    const raw = await superq('select lat, lng, landmark from lot_pickups where lot_id = $1', [lot]);
    expect(raw[0]).toMatchObject({ lat: null, lng: null, landmark: null });
    await expectPgError(setPickup(worker, lot), 'DH003');
    await expectPgError(rpc(recycler, 'mark_pickup_collected($1)', [lot]), 'DH003');
  });

  it('cannot be marked collected before a pickup point is set', async () => {
    const lot = await soldLot();
    await expectPgError(rpc(recycler, 'mark_pickup_collected($1)', [lot]), 'DH003');
  });

  it('my_pickups lists the buyer\'s lots, including ones waiting for a pickup point', async () => {
    const waiting = await soldLot();
    const set = await soldLot();
    await setPickup(worker, set);
    const list = (await rpc(recycler, 'my_pickups()')) as unknown as Row[];
    const byId = Object.fromEntries(list.map((p) => [p.lot_id, p]));
    expect(byId[waiting]).toMatchObject({ status: 'none', category: 'cable' });
    expect(byId[set]).toMatchObject({ status: 'scheduled' });
    expect(await rpc(otherRecycler, 'my_pickups()')).not.toContainEqual(expect.objectContaining({ lot_id: set }));
  });
});

describe('demo reset', () => {
  it('removes pickups on lots the demo account sold', async () => {
    const lot = await soldLot();
    await setPickup(worker, lot);
    await rpc(worker, 'reset_demo_data()');
    expect(await superq('select 1 from lot_pickups where lot_id = $1', [lot])).toHaveLength(0);
  });
});

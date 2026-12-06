// Row-level security, checked by running real queries as each role the same
// way the Supabase API does (SET ROLE + JWT claims) against our migrations.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, createUser, expectPgError, type SeededDb } from './harness';

let s: SeededDb;
const id = (email: string) => s.ids[email];
const W = 'worker.demo@dhatu.test';
const R_DEMO = 'recycler.demo@dhatu.test';          // approved, accepts batteries
const R_NOBATT = 'recycler01@seed.dhatu.test';      // approved, no batteries
const R_PENDING = 'recycler04@seed.dhatu.test';     // pending verification
const REFURB = 'refurb01@seed.dhatu.test';          // approved refurbisher
const OFFICER = 'officer.demo@dhatu.test';
const AUDITOR = 'auditor.demo@dhatu.test';
const PERM_DENIED = '42501';

beforeAll(async () => {
  s = await createSeededDb();
});

type Row = Record<string, unknown>;
const q = (email: string | null, sql: string, params: unknown[] = []) =>
  as(s.db, email ? 'authenticated' : 'anon', email ? id(email) : null, (tx) => tx.query<Row>(sql, params));

describe('public (anon)', () => {
  it('can read reference data (categories, prices, wards)', async () => {
    expect((await q(null, 'select * from categories')).length).toBe(10);
    expect((await q(null, 'select * from resale_prices')).length).toBeGreaterThan(40);
  });

  it('cannot read people, lots, trades or reports', async () => {
    for (const t of ['profiles', 'lots', 'trades', 'bids', 'citizen_reports', 'flags']) {
      await expectPgError(q(null, `select * from ${t}`), PERM_DENIED);
    }
  });

  it('cannot run seed or internal functions', async () => {
    await expectPgError(q(null, `select seed_world('[]'::jsonb)`), PERM_DENIED);
    await expectPgError(q(null, `select create_lot('{}'::jsonb)`), PERM_DENIED);
  });
});

describe('worker', () => {
  it('sees only their own lots', async () => {
    const rows = await q(W, 'select seller_id from lots');
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.seller_id))).toEqual(new Set([id(W)]));
  });

  it('sees only their own profile', async () => {
    const rows = await q(W, 'select id from profiles');
    expect(rows.map((r) => r.id)).toEqual([id(W)]);
  });

  it('cannot insert, update or delete lots directly', async () => {
    await expectPgError(q(W, `insert into lots (seller_id, category, is_working, weight_kg, fair_estimate_inr, pricing_method, route)
                              values ($1, 'cable', false, 1, 99999, 'scrap', 'recycle')`, [id(W)]), PERM_DENIED);
    await expectPgError(q(W, `update lots set fair_estimate_inr = 99999 where seller_id = $1`, [id(W)]), PERM_DENIED);
    await expectPgError(q(W, `delete from lots where seller_id = $1`, [id(W)]), PERM_DENIED);
  });

  it('cannot promote themselves to auditor', async () => {
    await expectPgError(q(W, `update profiles set role = 'auditor' where id = $1`, [id(W)]), PERM_DENIED);
  });

  it('can edit their own display name', async () => {
    await q(W, `update profiles set display_name = 'Salma' where id = $1`, [id(W)]);
    const r = await s.db.query<{ display_name: string }>('select display_name from profiles where id = $1', [id(W)]);
    expect(r.rows[0].display_name).toBe('Salma');
  });

  it('cannot see auditor flags or the hash-chain heads', async () => {
    expect(await q(W, 'select * from flags')).toEqual([]);
    await expectPgError(q(W, 'select * from chain_heads'), PERM_DENIED);
  });

  it('cannot attach a photo from another user\'s folder to a lot', async () => {
    await expectPgError(q(W, 'select create_lot($1::jsonb)', [JSON.stringify({
      category: 'cable', is_working: false, weight_kg: 2,
      photos: [{ path: `${id(R_DEMO)}/x.jpg`, sha256: 'd'.repeat(64) }],
    })]), 'DH005');
  });
});

describe('recyclers and refurbishers', () => {
  it('battery lots are visible only to recyclers that accept batteries', async () => {
    const withBatt = await q(R_DEMO, `select id from lots where is_battery and status = 'listed'`);
    expect(withBatt.length).toBeGreaterThan(0);
    expect(await q(R_NOBATT, `select id from lots where is_battery and buyer_id is distinct from $1`, [id(R_NOBATT)])).toEqual([]);
  });

  it('see listed lots plus lots they bought, never other people\'s sales', async () => {
    const rows = await q(R_DEMO, 'select status, buyer_id from lots');
    for (const r of rows) expect(r.status === 'listed' || r.buyer_id === id(R_DEMO)).toBe(true);
  });

  it('unverified (pending) recyclers see no lots', async () => {
    expect(await q(R_PENDING, 'select id from lots')).toEqual([]);
  });

  it('refurbishers get working and repairable lots, not recycle-only lots', async () => {
    const rows = await q(REFURB, `select route from lots where status = 'listed'`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(['reuse', 'repair', 'refurbish']).toContain(r.route);
  });

  it('cannot create lots (workers only)', async () => {
    await expectPgError(q(R_DEMO, 'select create_lot($1::jsonb)', [JSON.stringify({ category: 'cable', is_working: false, weight_kg: 1 })]), 'DH004');
  });

  it('cannot approve themselves', async () => {
    await expectPgError(q(R_PENDING, `select review_business($1, 'approved')`, [id(R_PENDING)]), 'DH004');
  });
});

describe('city officer', () => {
  it('gets no raw lot rows (exact GPS + seller stay private)', async () => {
    expect(await q(OFFICER, 'select id from lots')).toEqual([]);
  });

  it('has read-only access to all trades', async () => {
    const total = (await s.db.query<{ n: number }>('select count(*)::int n from trades')).rows[0].n;
    expect((await q(OFFICER, 'select id from trades')).length).toBe(total);
    await expectPgError(q(OFFICER, 'update trades set price_inr = 1'), PERM_DENIED);
  });

  it('can read citizen reports', async () => {
    expect((await q(OFFICER, 'select id from citizen_reports')).length).toBe(14);
  });
});

describe('auditor', () => {
  it('sees all lots and the flag queue', async () => {
    const total = (await s.db.query<{ n: number }>('select count(*)::int n from lots')).rows[0].n;
    expect((await q(AUDITOR, 'select id from lots')).length).toBe(total);
    expect((await q(AUDITOR, 'select id from flags')).length).toBeGreaterThan(0);
  });

  it('can edit price tables; workers cannot', async () => {
    await q(AUDITOR, `update material_rates set inr_per_kg = 730 where material = 'copper'`);
    const r = await s.db.query<{ v: string }>(`select inr_per_kg v from material_rates where material = 'copper'`);
    expect(Number(r.rows[0].v)).toBe(730);
    await q(W, `update material_rates set inr_per_kg = 1 where material = 'copper'`); // silently filtered by RLS
    const r2 = await s.db.query<{ v: string }>(`select inr_per_kg v from material_rates where material = 'copper'`);
    expect(Number(r2.rows[0].v)).toBe(730);
  });

  it('approving a recycler lets them see lots', async () => {
    await q(AUDITOR, `select review_business($1, 'approved')`, [id(R_PENDING)]);
    expect((await q(R_PENDING, 'select id from lots')).length).toBeGreaterThan(0);
  });
});

describe('signup', () => {
  it('cannot self-assign a privileged role', async () => {
    const u = await createUser(s.db, { role: 'auditor', display_name: 'Sneaky' });
    const r = await s.db.query<{ role: string }>('select role from profiles where id = $1', [u]);
    expect(r.rows[0].role).toBe('worker');
  });

  it('a recycler signup starts as a pending business', async () => {
    const u = await createUser(s.db, { role: 'recycler', org_name: 'Test Recyclers', cpcb_reg_no: 'X-1', accepts_batteries: 'true' });
    const r = await s.db.query<{ status: string; accepts_batteries: boolean; kind: string }>(
      'select status, accepts_batteries, kind from businesses where profile_id = $1', [u]);
    expect(r.rows[0]).toEqual({ status: 'pending', accepts_batteries: true, kind: 'recycler' });
  });
});

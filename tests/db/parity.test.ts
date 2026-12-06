// The server (SQL) is the authority for prices, routes, checklists and record
// hashes; the client (TS) mirrors them for instant/offline previews and for
// independent verification. These tests prove the two never drift apart.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, type SeededDb } from './harness';
import { buildReferenceSql, REFERENCE_MIGRATION } from '../../scripts/reference-sql';
import { estimatePrice, minimumBid, recommendRoute, type Condition, type PricingTables } from '../../src/shared/pricing';
import { pricingTablesFromRows, type ReferenceRows } from '../../src/shared/db-tables';
import { requiredChecklist } from '../../src/shared/safety';
import { verifyAllChains, type ChainedLot } from '../../src/shared/hashchain';

let s: SeededDb;
let tables: PricingTables;
let cats: { slug: string; reusable: boolean; repairable: boolean; has_screen: boolean; has_battery: boolean; is_battery: boolean }[];

beforeAll(async () => {
  s = await createSeededDb();
  const q = async <T,>(sql: string) => (await s.db.query<T>(sql)).rows;
  cats = await q('select * from categories order by slug');
  const rows: ReferenceRows = {
    categories: cats,
    device_models: await q('select id, category from device_models'),
    resale_prices: await q('select model_id, category, price_good_inr from resale_prices'),
    composition: await q('select category, material, kg_per_kg from composition'),
    material_rates: await q('select material, inr_per_kg from material_rates'),
    app_settings: await q('select key, value from app_settings'),
  };
  tables = pricingTablesFromRows(rows);
});

describe('reference data', () => {
  it('generated migration is up to date with src/config/*.json (run `npm run gen:seed`)', () => {
    const onDisk = readFileSync(resolve(__dirname, '../..', REFERENCE_MIGRATION), 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(buildReferenceSql());
  });

  it('labels prices SAMPLE DATA and impact factors ESTIMATE', async () => {
    const labels = await s.db.query<{ l: string }>(
      `select distinct data_label l from resale_prices union select distinct data_label from material_rates`);
    expect(labels.rows.map((r) => r.l)).toEqual(['SAMPLE DATA']);
    const f = await s.db.query<{ l: string }>('select distinct data_label l from impact_factors');
    expect(f.rows.map((r) => r.l)).toEqual(['ESTIMATE']);
  });

  it('has ~35+ phone models for OCR lookup', async () => {
    const r = await s.db.query<{ n: number }>(`select count(*)::int n from device_models where category = 'phone'`);
    expect(r.rows[0].n).toBeGreaterThanOrEqual(35);
  });
});

describe('pricing: SQL estimate_price() == TS estimatePrice()', () => {
  it('agrees across categories, models, conditions, quantities and weights', async () => {
    const models = (await s.db.query<{ id: number; category: string }>('select id, category from device_models')).rows;
    const cases: { cat: string; model: number | null; working: boolean; cond: Condition | null; kg: number; qty: number }[] = [];
    const conds: (Condition | null)[] = ['good', 'fair', 'poor', null];
    for (const c of cats) {
      const sample = models.filter((m) => m.category === c.slug).slice(0, 3).map((m) => m.id);
      for (const model of [null, ...sample, models[0].id]) {
        for (const working of [true, false]) {
          for (const cond of conds) {
            for (const [kg, qty] of [[0.173, 1], [2.5, 3], [17.25, 1]] as const) {
              cases.push({ cat: c.slug, model, working, cond, kg, qty });
            }
          }
        }
      }
    }
    for (const k of cases) {
      const r = await s.db.query<{ estimate_inr: string; method: string }>(
        'select * from estimate_price($1, $2, $3, $4, $5, $6)', [k.cat, k.model, k.working, k.cond, k.kg, k.qty]);
      const ts = estimatePrice({ category: k.cat, modelKey: k.model, isWorking: k.working, condition: k.cond, weightKg: k.kg, quantity: k.qty }, tables);
      expect({ case: k, inr: Number(r.rows[0].estimate_inr), method: r.rows[0].method })
        .toEqual({ case: k, inr: ts.estimateInr, method: ts.method });
    }
    expect(cases.length).toBeGreaterThan(300);
  });
});

describe('routes and safety checklist: SQL == TS', () => {
  it('recommend_route agrees', async () => {
    for (const c of cats) {
      for (const working of [true, false]) {
        for (const repairable of [true, false]) {
          const r = await s.db.query<{ r: string }>('select recommend_route($1, $2, $3) r', [c.slug, working, repairable]);
          expect([c.slug, working, repairable, r.rows[0].r]).toEqual([c.slug, working, repairable, recommendRoute(c, working, repairable)]);
        }
      }
    }
  });

  it('required_checklist agrees', async () => {
    for (const c of cats) {
      const r = await s.db.query<{ r: string[] }>('select required_checklist($1) r', [c.slug]);
      expect([c.slug, r.rows[0].r]).toEqual([c.slug, requiredChecklist(c)]);
    }
  });
});

describe('tamper-evident record: SQL hashes verify in TS', () => {
  const lotCols = `id, seller_id, category, model_text, is_working, is_hazardous, quantity, weight_kg,
    fair_estimate_inr, route, lat, lng, ward_id, created_at, chain_seq, photo_sha256, prev_hash, record_hash`;

  it('every seeded seller chain verifies', async () => {
    const lots = (await s.db.query<ChainedLot>(`select ${lotCols} from lots`)).rows;
    expect(lots.length).toBeGreaterThan(100);
    const results = await verifyAllChains(lots);
    for (const [seller, r] of results) expect({ seller, ...r }).toMatchObject({ seller, ok: true });
  });

  it('a lot created through create_lot() verifies, and its estimate matches the TS preview', async () => {
    const worker = s.ids['worker.demo@dhatu.test'];
    const created = await as(s.db, 'authenticated', worker, (tx) =>
      tx.query<{ r: { id: string; fair_estimate_inr: number; record_hash: string } }>('select create_lot($1::jsonb) r', [
        JSON.stringify({
          category: 'cable', is_working: false, weight_kg: 7.333, lat: 28.6711, lng: 77.2699,
          model_text: 'Mixed "copper" wire / तार',
          checklist: { devices_intact: true, no_burning: true, cables_unburnt: true },
          photos: [{ path: `${worker}/a.jpg`, sha256: 'c'.repeat(64), phash: '0123456789abcdef' }],
        }),
      ]));
    const r = created[0].r;
    expect(Number(r.fair_estimate_inr)).toBe(estimatePrice({ category: 'cable', isWorking: false, weightKg: 7.333 }, tables).estimateInr);

    const mine = (await s.db.query<ChainedLot>(`select ${lotCols} from lots where seller_id = $1`, [worker])).rows;
    const result = (await verifyAllChains(mine)).get(worker)!;
    expect(result).toMatchObject({ ok: true, checked: mine.length });
  });

  it('editing a past lot directly in the database breaks the chain', async () => {
    const victim = (await s.db.query<{ id: string; seller_id: string }>(
      `select id, seller_id from lots where chain_seq = 2 limit 1`)).rows[0];
    await s.db.query('update lots set weight_kg = weight_kg * 10 where id = $1', [victim.id]);
    const lots = (await s.db.query<ChainedLot>(`select ${lotCols} from lots where seller_id = $1`, [victim.seller_id])).rows;
    const r = (await verifyAllChains(lots)).get(victim.seller_id)!;
    expect(r).toMatchObject({ ok: false, broken: { chainSeq: 2, reason: 'hash_mismatch' } });
  });
});

describe('bid floor: SQL min_bid_for == TS minimumBid', () => {
  it('matches across awkward amounts', async () => {
    const amounts = [0, 0.5, 1, 1.25, 41, 99.99, 1050, 1234.56, 52500, 74999.99, 1000000];
    const rows = (await s.db.query<{ f: string; m: string }>(
      'select f::text, min_bid_for(f)::text m from unnest($1::numeric[]) f', [amounts])).rows;
    for (const r of rows) expect([r.f, Number(r.m)]).toEqual([r.f, minimumBid(Number(r.f))]);
  });
});

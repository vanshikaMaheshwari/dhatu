// The worker flow's server side: create_lot() with the payload the sell flow sends.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, expectPgError, type SeededDb } from './harness';

let s: SeededDb;
let worker: string;
let galaxyId: number;

beforeAll(async () => {
  s = await createSeededDb();
  worker = s.ids['worker.demo@dhatu.test'];
  galaxyId = (await s.db.query<{ id: number }>(`select id from device_models where code_pattern = 'SM-S938'`)).rows[0].id;
});

const create = (p: Record<string, unknown>) =>
  as(s.db, 'authenticated', worker, async (tx) => (await tx.query<{ r: Record<string, unknown> }>('select create_lot($1::jsonb) r', [JSON.stringify(p)]))[0].r);

const photo = (n: string) => ({ path: `${worker}/${n}.jpg`, sha256: n.repeat(64).slice(0, 64), phash: '00ff00ff00ff00ff', kind: 'main' });

describe('create_lot from the sell flow', () => {
  it('working phone with a known model: buyback price, reuse route, ward from GPS, photos stored', async () => {
    const r = await create({
      category: 'phone', model_id: galaxyId, model_text: 'Galaxy S25 Ultra', is_working: true, condition: 'fair',
      weight_kg: 0.22, quantity: 1, lat: 28.6705, lng: 77.2690,
      checklist: { devices_intact: true, no_burning: true, screen_unbroken: true, battery_checked: true },
      photos: [photo('a'), { ...photo('b'), kind: 'label' }],
    });
    expect(r).toMatchObject({ fair_estimate_inr: 52500, pricing_method: 'resale', route: 'reuse', checklist_complete: true, is_hazardous: false });
    const lot = (await s.db.query<Record<string, unknown>>('select ward_id, status, photo_sha256 from lots where id = $1', [r.id])).rows[0];
    expect(lot).toMatchObject({ ward_id: 'seelampur', status: 'listed' });
    expect(lot.photo_sha256).toEqual(['a'.repeat(64), 'b'.repeat(64)]);
    const photos = (await s.db.query('select kind from lot_photos where lot_id = $1 order by kind', [r.id])).rows;
    expect(photos).toEqual([{ kind: 'label' }, { kind: 'main' }]);
  });

  it('ignores a client-supplied price: the server computes it', async () => {
    const r = await create({ category: 'phone', model_id: galaxyId, is_working: true, condition: 'good', weight_kg: 0.2, fair_estimate_inr: 9999999 });
    expect(r.fair_estimate_inr).toBe(75000);
  });

  it('dead but repairable device goes to repairers first', async () => {
    const r = await create({ category: 'laptop', is_working: false, is_repairable: true, weight_kg: 2.1 });
    expect(r).toMatchObject({ route: 'repair', pricing_method: 'scrap' });
  });

  it('battery lot is tagged hazardous and recorded as a battery stream', async () => {
    const r = await create({ category: 'battery_li', is_working: false, weight_kg: 1.5, quantity: 20, checklist: { devices_intact: true } });
    expect(r).toMatchObject({ is_hazardous: true, route: 'recycle', checklist_complete: false });
    const lot = (await s.db.query<{ is_battery: boolean }>('select is_battery from lots where id = $1', [r.id])).rows[0];
    expect(lot.is_battery).toBe(true);
  });

  it('cable lots record the kg sold unburnt', async () => {
    const r = await create({ category: 'cable', is_working: false, weight_kg: 8.5 });
    const lot = (await s.db.query<{ cable_unburnt_kg: string }>('select cable_unburnt_kg from lots where id = $1', [r.id])).rows[0];
    expect(Number(lot.cable_unburnt_kg)).toBe(8.5);
  });

  it('lot without GPS is still listed, with no ward', async () => {
    const r = await create({ category: 'charger', is_working: true, condition: 'good', weight_kg: 0.6, quantity: 4 });
    const lot = (await s.db.query<{ ward_id: string | null }>('select ward_id from lots where id = $1', [r.id])).rows[0];
    expect(lot.ward_id).toBeNull();
  });

  it('rejects bad input with a friendly code', async () => {
    await expectPgError(create({ category: 'spaceship', is_working: false, weight_kg: 1 }), 'DH005');
    await expectPgError(create({ category: 'cable', is_working: false, weight_kg: 0 }), 'DH005');
    await expectPgError(create({ category: 'cable', is_working: false, weight_kg: 'lots' }), 'DH005');
    await expectPgError(create({ category: 'cable', is_working: false, weight_kg: 1, photos: [{ path: `${worker}/x.jpg`, sha256: 'nothex' }] }), 'DH005');
  });
});

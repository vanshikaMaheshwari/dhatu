// Milestone 5: the City Officer's aggregated, anonymised dashboard and the
// public, rate-limited citizen report form, against the real migrations + RLS.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createSeededDb, expectPgError, type SeededDb } from './harness';

let s: SeededDb;
let officer: string;
let auditor: string;
let worker: string;
let recycler: string;

type Row = Record<string, unknown>;
const superq = async <R = Row>(sql: string, params: unknown[] = []) => (await s.db.query<R>(sql, params)).rows;
const rpc = (user: string | null, sql: string, params: unknown[] = [], headers?: Row) =>
  as(s.db, user ? 'authenticated' : 'anon', user, async (tx) => {
    if (headers) await tx.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(headers)]);
    return (await tx.query<{ r: Row }>(`select ${sql} r`, params))[0]?.r;
  });
const report = (ip: string, extra: Partial<{ kind: string; lat: number; lng: number; note: string; photo: string }> = {}) =>
  rpc(null, 'submit_citizen_report($1, $2, $3, $4, $5, null)',
    [extra.kind ?? 'burning', extra.lat ?? 28.6702, extra.lng ?? 77.2685, extra.note ?? null, extra.photo ?? null],
    { 'x-forwarded-for': `${ip}, 10.0.0.1` });

beforeAll(async () => {
  s = await createSeededDb();
  officer = s.ids['officer.demo@dhatu.test'];
  auditor = s.ids['auditor.demo@dhatu.test'];
  worker = s.ids['worker.demo@dhatu.test'];
  recycler = s.ids['recycler.demo@dhatu.test'];
});

describe('city_dashboard()', () => {
  it('only officers and auditors can read it', async () => {
    expect(await rpc(officer, 'city_dashboard()')).toBeTruthy();
    expect(await rpc(auditor, 'city_dashboard(30)')).toBeTruthy();
    await expectPgError(rpc(worker, 'city_dashboard()'), 'DH004');
    await expectPgError(rpc(recycler, 'city_dashboard()'), 'DH004');
    await expectPgError(rpc(null, 'city_dashboard()'), '42501');
  });

  it('totals and outcome split add up to the lots table', async () => {
    const d = (await rpc(officer, 'city_dashboard()'))!;
    const [x] = await superq<{ lots: number; kg: string; done: number }>(
      `select count(*)::int lots, round(sum(weight_kg), 1) kg, count(*) filter (where status in ('sold','refurbished'))::int done from lots`);
    const t = d.totals as Row;
    expect(t.lots).toBe(x.lots);
    expect(Number(t.weight_kg)).toBe(Number(x.kg));
    expect(t.lots_formal).toBe(x.done);
    const o = d.outcomes as Record<string, { lots: number }>;
    expect(o.repaired_reused.lots + o.recycled.lots + o.unresolved.lots).toBe(x.lots);
    expect(o.repaired_reused.lots).toBeGreaterThan(0);
    expect(o.recycled.lots).toBeGreaterThan(0);
    expect(o.unresolved.lots).toBeGreaterThan(0);
    expect(Number(t.co2e_kg)).toBeGreaterThan(0);
    expect(d.impact_label).toBe('ESTIMATE');
  });

  it('is anonymised: no seller ids or exact lot coordinates, small cells hidden', async () => {
    const d = (await rpc(officer, 'city_dashboard()'))!;
    const text = JSON.stringify(d);
    const sellers = await superq<{ seller_id: string }>('select distinct seller_id from lots');
    for (const { seller_id } of sellers) expect(text).not.toContain(seller_id);
    const exact = await superq<{ lat: string }>('select lat::text lat from lots where lat is not null limit 20');
    const cells = d.cells as { lat: number; lng: number; lots: number }[];
    expect(cells.length).toBeGreaterThan(5);
    const deg = Number((d.privacy as Row).cell_deg);
    for (const c of cells) expect(Math.abs(c.lat / deg - Math.round(c.lat / deg))).toBeLessThan(1e-6);
    for (const e of exact) expect(cells.some((c) => String(c.lat) === e.lat && e.lat.split('.')[1]?.length > 3)).toBe(false);
    const shown = cells.reduce((a, c) => a + c.lots, 0);
    expect(shown + Number(d.cells_hidden_lots)).toBe((d.totals as Row).lots);
  });

  it('the time window filters lots', async () => {
    const all = (await rpc(officer, 'city_dashboard()'))!.totals as Row;
    const week = (await rpc(officer, 'city_dashboard(7)'))!.totals as Row;
    expect(Number(week.lots)).toBeLessThan(Number(all.lots));
    await expectPgError(rpc(officer, 'city_dashboard(0)'), 'DH005');
  });

  it('officers still cannot read raw lots', async () => {
    const rows = await as(s.db, 'authenticated', officer, (tx) => tx.query('select id from lots'));
    expect(rows).toHaveLength(0);
  });
});

describe('citizen reports', () => {
  it('anyone can report without logging in; the ward is filled in and the IP is not stored', async () => {
    const r = (await report('203.0.113.7', { note: 'Wires burning behind the market' }))!;
    expect(r.ward_id).toBe('seelampur');
    expect(String(r.ref)).toHaveLength(8);
    const [row] = await superq<{ ip_hash: string; status: string }>('select ip_hash, status from citizen_reports where id = $1', [r.id]);
    expect(row.status).toBe('open');
    expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.ip_hash).not.toContain('203.0.113.7');
  });

  it('rate-limits each caller (5 per hour by default)', async () => {
    for (let i = 0; i < 5; i++) await report('198.51.100.9');
    await expectPgError(report('198.51.100.9'), 'DH006');
    expect(await report('198.51.100.10')).toBeTruthy(); // a different caller is fine
  });

  it('rejects bad input and places outside the city', async () => {
    await expectPgError(report('192.0.2.1', { kind: 'littering' }), 'DH005');
    await expectPgError(report('192.0.2.1', { photo: '../lots/x.jpg' }), 'DH005');
    await expectPgError(report('192.0.2.1', { note: 'x'.repeat(501) }), 'DH005');
    await expectPgError(report('192.0.2.1', { lat: 19.07, lng: 72.87 }), 'DH009');
  });

  it('the public cannot read reports; officers can, without the caller hash', async () => {
    await expect(as(s.db, 'anon', null, (tx) => tx.query('select id from citizen_reports'))).rejects.toThrow();
    const rows = await as(s.db, 'authenticated', officer, (tx) => tx.query('select id, kind, status from citizen_reports'));
    expect(rows.length).toBeGreaterThan(10);
    await expect(as(s.db, 'authenticated', officer, (tx) => tx.query('select ip_hash from citizen_reports'))).rejects.toThrow();
    expect(await as(s.db, 'authenticated', worker, (tx) => tx.query('select id from citizen_reports'))).toHaveLength(0);
  });

  it('officers mark a report "action taken"; others cannot', async () => {
    const r = (await report('203.0.113.50'))!;
    await expectPgError(rpc(worker, 'mark_report_action($1, $2)', [r.id, 'done']), 'DH004');
    await expectPgError(rpc(auditor, 'mark_report_action($1, $2)', [r.id, 'done']), 'DH004');
    await expectPgError(rpc(officer, 'mark_report_action($1, $2)', [r.id, '  ']), 'DH005');
    const out = (await rpc(officer, 'mark_report_action($1, $2)', [r.id, 'Team sent, fire put out']))!;
    expect(out.status).toBe('action_taken');
    await expectPgError(rpc(officer, 'mark_report_action($1, $2)', [r.id, 'again']), 'DH003');
    await expect(as(s.db, 'authenticated', officer, (tx) =>
      tx.query(`update citizen_reports set status = 'open' where id = $1`, [r.id]))).rejects.toThrow();
  });

  it('demo reset puts the officer\'s actions back', async () => {
    const [open] = await superq<{ id: string }>(`select id from citizen_reports where is_seed and status = 'open' limit 1`);
    await rpc(officer, 'mark_report_action($1, $2)', [open.id, 'Checked']);
    await rpc(officer, 'reset_demo_data()');
    const [after] = await superq<{ status: string }>('select status from citizen_reports where id = $1', [open.id]);
    expect(after.status).toBe('open');
  });
});

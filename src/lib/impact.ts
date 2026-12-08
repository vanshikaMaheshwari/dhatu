// Client side of the impact ESTIMATES (milestone 4).
import { db } from './supabase';
import { normaliseWorkerImpact, type WorkerImpact } from '../shared/badges';
import type { LotImpact } from '../shared/impact';

export async function workerImpact(): Promise<WorkerImpact> {
  const { data, error } = await db().rpc('worker_impact');
  if (error) throw error;
  return normaliseWorkerImpact((data ?? {}) as Record<string, unknown>);
}

/** A lot's stored impact snapshot (jsonb) with numbers coerced; null if missing. */
export function toLotImpact(raw: unknown): LotImpact | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const n = (k: string) => Number(r[k] ?? 0);
  const mats = (r.materials ?? {}) as Record<string, number | string>;
  return {
    label: 'ESTIMATE',
    basis: r.basis === 'reuse' ? 'reuse' : 'recycle',
    materials: Object.fromEntries(Object.entries(mats).map(([k, v]) => [k, Number(v)])),
    materials_kg: n('materials_kg'),
    co2e_kg: n('co2e_kg'),
    cable_unburnt_kg: n('cable_unburnt_kg'),
    battery_kg: n('battery_kg'),
  };
}

// Worker badges, computed from public.worker_impact() totals. Pure and
// unit-tested. Badges reward safe handling and the waste hierarchy, never
// volume of dismantling.

export interface WorkerImpact {
  label: 'ESTIMATE';
  lots_sold: number;
  lots_listed: number;
  earnings_inr: number;
  materials_kg: number;
  co2e_kg: number;
  cable_unburnt_kg: number;
  battery_kg: number;
  battery_lots_safe: number;
  reuse_lots: number;
  devices_reused: number;
  full_checklist_lots: number;
  materials: Record<string, number>;
}

export type BadgeId = 'first_sale' | 'unburnt_cable' | 'battery_safe' | 'reuse_first' | 'safety_star' | 'ten_lots';

export interface Badge {
  id: BadgeId;
  earned: boolean;
  current: number;
  target: number;
}

const RULES: { id: BadgeId; target: number; value: (w: WorkerImpact) => number }[] = [
  { id: 'first_sale', target: 1, value: (w) => w.lots_sold },
  { id: 'unburnt_cable', target: 5, value: (w) => w.cable_unburnt_kg },
  { id: 'battery_safe', target: 1, value: (w) => w.battery_lots_safe },
  { id: 'reuse_first', target: 1, value: (w) => w.reuse_lots },
  { id: 'safety_star', target: 5, value: (w) => w.full_checklist_lots },
  { id: 'ten_lots', target: 10, value: (w) => w.lots_sold },
];

/** Numbers from Postgres arrive as numbers or numeric strings. */
export function normaliseWorkerImpact(raw: Record<string, unknown>): WorkerImpact {
  const n = (k: string) => Number(raw[k] ?? 0);
  const mats = (raw.materials ?? {}) as Record<string, number | string>;
  return {
    label: 'ESTIMATE',
    lots_sold: n('lots_sold'),
    lots_listed: n('lots_listed'),
    earnings_inr: n('earnings_inr'),
    materials_kg: n('materials_kg'),
    co2e_kg: n('co2e_kg'),
    cable_unburnt_kg: n('cable_unburnt_kg'),
    battery_kg: n('battery_kg'),
    battery_lots_safe: n('battery_lots_safe'),
    reuse_lots: n('reuse_lots'),
    devices_reused: n('devices_reused'),
    full_checklist_lots: n('full_checklist_lots'),
    materials: Object.fromEntries(Object.entries(mats).map(([k, v]) => [k, Number(v)])),
  };
}

export function computeBadges(w: WorkerImpact): Badge[] {
  return RULES.map((r) => {
    const current = r.value(w);
    return { id: r.id, earned: current >= r.target, current: Math.min(current, r.target), target: r.target };
  });
}

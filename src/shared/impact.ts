// Impact estimate for a lot. Mirrors public.lot_impact() (tests compare them).
// Every number here is an ESTIMATE from placeholder factors whose sources are
// still TODO (see src/config/impact-factors.json). These are NOT carbon credits.
//
//   materials (kg)  = lot weight x composition share, per material
//   CO2e avoided    = recycle basis: sum(material kg x CO2e factor vs virgin production)
//                     reuse basis (reuse/repair/refurbish route, category in the
//                     reuse table): avoided manufacture of a new device x quantity
//                     (the device stays whole, so its materials are not counted again)
//   cable unburnt   = weight of a cable lot sold whole instead of burnt for copper
//   battery handled = lithium-ion cell weight handed over safely
//
// A lot only counts towards a worker's or the city's totals once it is sold
// to a registered recycler or refurbisher (or refurbished).
import impactJson from '../config/impact-factors.json';
import type { Route } from './pricing';

export interface ImpactTables {
  /** category -> material -> kg of material per kg of device */
  composition: Record<string, Record<string, number>>;
  /** material -> kg CO2e avoided per kg recovered */
  co2ePerKg: Record<string, number>;
  /** category -> kg CO2e of manufacturing avoided per device reused */
  reuseAvoided: Record<string, number>;
}

export type ImpactBasis = 'reuse' | 'recycle';

export interface LotImpact {
  label: 'ESTIMATE';
  basis: ImpactBasis;
  /** material -> kg (3 dp) */
  materials: Record<string, number>;
  materials_kg: number;
  co2e_kg: number;
  cable_unburnt_kg: number;
  battery_kg: number;
}

/** Round half away from zero to d decimals, robust to float noise (matches SQL round(x, d)). */
export function roundTo(x: number, d: number): number {
  const scaled = Number((Math.abs(x) * 10 ** d).toFixed(6));
  return (Math.sign(x) * Math.round(scaled)) / 10 ** d;
}

const REUSE_ROUTES: Route[] = ['reuse', 'repair', 'refurbish'];

export function computeImpact(
  input: { category: string; route: Route; weightKg: number; quantity?: number },
  t: ImpactTables,
): LotImpact {
  const comp = t.composition[input.category] ?? {};
  const w = input.weightKg;
  const reuse = t.reuseAvoided[input.category];
  const basis: ImpactBasis = REUSE_ROUTES.includes(input.route) && reuse !== undefined ? 'reuse' : 'recycle';

  const materials: Record<string, number> = {};
  let shareSum = 0;
  let co2 = 0;
  for (const [m, share] of Object.entries(comp)) {
    if (!(share > 0)) continue;
    materials[m] = roundTo(share * w, 3);
    shareSum += share;
    co2 += share * w * (t.co2ePerKg[m] ?? 0);
  }
  if (basis === 'reuse') co2 = reuse * Math.max(input.quantity ?? 1, 1);

  return {
    label: 'ESTIMATE',
    basis,
    materials,
    materials_kg: roundTo(shareSum * w, 3),
    co2e_kg: roundTo(co2, 2),
    cable_unburnt_kg: input.category === 'cable' ? roundTo(w, 3) : 0,
    battery_kg: roundTo((comp.battery_li ?? 0) * w, 3),
  };
}

const notMeta = ([k]: [string, unknown]) => !k.startsWith('_');

/** Tables from the bundled ESTIMATE config (offline fallback and tests). */
export function impactTablesFromConfig(): ImpactTables {
  return {
    composition: Object.fromEntries(Object.entries(impactJson.composition).filter(notMeta)) as Record<string, Record<string, number>>,
    co2ePerKg: Object.fromEntries(
      Object.entries(impactJson.co2e_avoided_per_kg).filter(notMeta).map(([m, f]) => [m, (f as { value: number }).value]),
    ),
    reuseAvoided: Object.fromEntries(
      Object.entries(impactJson.reuse_avoided_manufacture_co2e_kg).filter(notMeta),
    ) as Record<string, number>,
  };
}

/** Tables from rows of the live reference tables. */
export function impactTablesFromRows(r: {
  composition: { category: string; material: string; kg_per_kg: number | string }[];
  impact_factors: { material: string; co2e_kg_per_kg: number | string }[];
  app_settings: { key: string; value: unknown }[];
}): ImpactTables {
  const composition: Record<string, Record<string, number>> = {};
  for (const c of r.composition) {
    composition[c.category] = { ...(composition[c.category] ?? {}), [c.material]: Number(c.kg_per_kg) };
  }
  const reuse = (r.app_settings.find((s) => s.key === 'reuse_avoided_manufacture_co2e_kg')?.value ?? {}) as Record<string, number | string>;
  return {
    composition,
    co2ePerKg: Object.fromEntries(r.impact_factors.map((f) => [f.material, Number(f.co2e_kg_per_kg)])),
    reuseAvoided: Object.fromEntries(Object.entries(reuse).map(([k, v]) => [k, Number(v)])),
  };
}

export const IMPACT_METHOD = impactJson.method;
export const IMPACT_UPDATED = impactJson.last_updated;

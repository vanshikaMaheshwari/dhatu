// Builds PricingTables from rows of the live reference tables (which auditors
// can edit). Model keys are device_models.id as strings.
import type { CategoryInfo, Condition, PricingTables } from './pricing';

export interface ReferenceRows {
  categories: { slug: string; reusable: boolean; repairable: boolean }[];
  device_models: { id: number; category: string }[];
  resale_prices: { model_id: number | null; category: string | null; price_good_inr: number | string }[];
  composition: { category: string; material: string; kg_per_kg: number | string }[];
  material_rates: { material: string; inr_per_kg: number | string }[];
  app_settings: { key: string; value: unknown }[];
}

export function pricingTablesFromRows(r: ReferenceRows): PricingTables {
  const categories: Record<string, CategoryInfo> = {};
  for (const c of r.categories) categories[c.slug] = { slug: c.slug, reusable: c.reusable, repairable: c.repairable };

  const modelCategory: Record<string, string> = {};
  for (const m of r.device_models) modelCategory[String(m.id)] = m.category;

  const resaleByModel: Record<string, number> = {};
  const resaleByCategory: Record<string, number> = {};
  for (const p of r.resale_prices) {
    if (p.model_id !== null) resaleByModel[String(p.model_id)] = Number(p.price_good_inr);
    else if (p.category !== null) resaleByCategory[p.category] = Number(p.price_good_inr);
  }

  const composition: Record<string, Record<string, number>> = {};
  for (const c of r.composition) {
    composition[c.category] = { ...(composition[c.category] ?? {}), [c.material]: Number(c.kg_per_kg) };
  }

  const materialRates = Object.fromEntries(r.material_rates.map((m) => [m.material, Number(m.inr_per_kg)]));
  const setting = (k: string) => r.app_settings.find((s) => s.key === k)?.value;
  const cf = (setting('condition_factors') ?? { good: 1, fair: 0.7, poor: 0.45 }) as Record<Condition, number>;

  return {
    categories,
    modelCategory,
    resaleByModel,
    resaleByCategory,
    composition,
    materialRates,
    conditionFactors: cf,
    scrapValueShare: Number(setting('scrap_value_share') ?? 0.7),
    unburntCableBonusPerKg: Number(setting('unburnt_cable_bonus_inr_per_kg') ?? 0),
  };
}

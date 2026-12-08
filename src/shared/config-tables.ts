// Builds pricing tables from the bundled SAMPLE DATA config, keyed by model
// code. Used for tests and as the offline fallback before the live tables
// (which auditors may have edited) are fetched from Supabase.
import categoriesJson from '../config/categories.json';
import pricingJson from '../config/pricing-sample.json';
import impactJson from '../config/impact-factors.json';
import type { CategoryInfo, Condition, PricingTables } from './pricing';

const notMeta = ([k]: [string, unknown]) => !k.startsWith('_');

export function pricingTablesFromConfig(): PricingTables {
  const categories: Record<string, CategoryInfo> = {};
  for (const c of categoriesJson.categories) {
    categories[c.slug] = { slug: c.slug, reusable: c.reusable, repairable: c.repairable };
  }
  const modelCategory: Record<string, string> = {};
  const resaleByModel: Record<string, number> = {};
  for (const m of pricingJson.models) {
    modelCategory[m.code] = m.category;
    resaleByModel[m.code] = m.price_good;
  }
  const resaleByCategory = Object.fromEntries(
    Object.entries(pricingJson.category_resale).filter(notMeta),
  ) as Record<string, number>;
  const composition = Object.fromEntries(
    Object.entries(impactJson.composition).filter(notMeta),
  ) as Record<string, Record<string, number>>;
  const materialRates = Object.fromEntries(pricingJson.material_rates.map((m) => [m.material, m.inr_per_kg]));
  return {
    categories,
    modelCategory,
    resaleByModel,
    resaleByCategory,
    composition,
    materialRates,
    conditionFactors: pricingJson.condition_factors as Record<Condition, number>,
    scrapValueShare: pricingJson.scrap_value_share,
    unburntCableBonusPerKg: pricingJson.unburnt_cable_bonus_inr_per_kg,
  };
}

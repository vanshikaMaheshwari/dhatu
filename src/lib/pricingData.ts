// Reference data for the sell flow: categories, device models and pricing
// tables. Live tables from Supabase (auditors may have edited them), with the
// bundled SAMPLE DATA as a fallback when offline.
import categoriesJson from '../config/categories.json';
import pricingJson from '../config/pricing-sample.json';
import { pricingTablesFromConfig } from '../shared/config-tables';
import { pricingTablesFromRows, type ReferenceRows } from '../shared/db-tables';
import type { PricingTables } from '../shared/pricing';
import { impactTablesFromConfig, impactTablesFromRows, type ImpactTables } from '../shared/impact';
import type { ModelEntry } from '../device-id/match';
import type { SafetyCategory } from '../shared/safety';
import { supabase } from './supabase';
import { logError } from './errors';
import { useQuery } from './useQuery';

export interface CategoryRow extends SafetyCategory {
  name: string;
  name_hi: string | null;
  is_hazardous: boolean;
  reusable: boolean;
  repairable: boolean;
  typical_kg_min: number;
  typical_kg_max: number;
}

export interface SellReference {
  source: 'live' | 'bundled';
  categories: CategoryRow[];
  models: ModelEntry[];
  tables: PricingTables;
  impact: ImpactTables;
  pricesUpdated: string;
  minBidRatio: number;
}

function bundled(): SellReference {
  return {
    source: 'bundled',
    categories: categoriesJson.categories as CategoryRow[],
    models: pricingJson.models.map((m) => ({
      key: m.code, code: m.code, match: m.match as 'code' | 'name', brand: m.brand, name: m.name, category: m.category,
    })),
    tables: pricingTablesFromConfig(),
    impact: impactTablesFromConfig(),
    pricesUpdated: pricingJson.last_updated,
    minBidRatio: 0.8,
  };
}

async function live(): Promise<SellReference> {
  if (!supabase) throw new Error('offline');
  const sb = supabase;
  const [cats, models, prices, comp, rates, settings, factors] = await Promise.all([
    sb.from('categories').select('*'),
    sb.from('device_models').select('id, code_pattern, match_kind, brand, name, category'),
    sb.from('resale_prices').select('model_id, category, price_good_inr'),
    sb.from('composition').select('category, material, kg_per_kg'),
    sb.from('material_rates').select('material, inr_per_kg'),
    sb.from('app_settings').select('key, value'),
    sb.from('impact_factors').select('material, co2e_kg_per_kg'),
  ]);
  const err = cats.error ?? models.error ?? prices.error ?? comp.error ?? rates.error ?? settings.error ?? factors.error;
  if (err) throw err;

  const categories = (cats.data as CategoryRow[]).map((c) => ({
    ...c, typical_kg_min: Number(c.typical_kg_min), typical_kg_max: Number(c.typical_kg_max),
  }));
  const modelRows = models.data as { id: number; code_pattern: string; match_kind: 'code' | 'name'; brand: string; name: string; category: string }[];
  const rows: ReferenceRows = {
    categories,
    device_models: modelRows,
    resale_prices: prices.data as ReferenceRows['resale_prices'],
    composition: comp.data as ReferenceRows['composition'],
    material_rates: rates.data as ReferenceRows['material_rates'],
    app_settings: settings.data as ReferenceRows['app_settings'],
  };
  const setting = (k: string) => rows.app_settings.find((s) => s.key === k)?.value;
  return {
    source: 'live',
    categories,
    models: modelRows.map((m) => ({
      key: String(m.id), code: m.code_pattern, match: m.match_kind, brand: m.brand, name: m.name, category: m.category,
    })),
    tables: pricingTablesFromRows(rows),
    impact: impactTablesFromRows({ ...rows, impact_factors: factors.data as { material: string; co2e_kg_per_kg: number }[] }),
    pricesUpdated: String(setting('prices_last_updated') ?? pricingJson.last_updated),
    minBidRatio: Number(setting('min_bid_ratio') ?? 0.8),
  };
}

let cache: Promise<SellReference> | null = null;

export function loadSellReference(): Promise<SellReference> {
  cache ??= live().catch((e) => {
    logError('load live reference data, using bundled sample data', e);
    cache = null; // try live again next time
    return bundled();
  });
  return cache;
}

export function useSellReference() {
  return useQuery(loadSellReference, []);
}

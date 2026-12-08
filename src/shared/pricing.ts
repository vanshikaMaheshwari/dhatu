// Fair-price estimate. Mirrors public.estimate_price() (the server is the
// authority: it recomputes on create_lot so the 80% bid floor cannot be gamed).
// The client uses this for an instant, offline preview.
//
//   Working + reusable category: buyback price (model, else category) x condition factor x quantity
//   Otherwise: scrap = weight x sum(composition share x material rate) x scrap value share
//              + for cable sold whole: weight x unburnt-cable bonus per kg
//
// All prices are SAMPLE DATA.

export type Condition = 'good' | 'fair' | 'poor';
export type PricingMethod = 'resale' | 'scrap';
export type Route = 'reuse' | 'repair' | 'refurbish' | 'recycle';

export interface CategoryInfo {
  slug: string;
  reusable: boolean;
  repairable: boolean;
}

export interface PricingTables {
  categories: Record<string, CategoryInfo>;
  /** model key (DB id or model code) -> category slug */
  modelCategory: Record<string, string>;
  /** model key -> buyback price in good condition (INR) */
  resaleByModel: Record<string, number>;
  /** category slug -> fallback buyback price in good condition (INR) */
  resaleByCategory: Record<string, number>;
  /** category -> material -> kg of material per kg of device */
  composition: Record<string, Record<string, number>>;
  /** material -> INR per kg */
  materialRates: Record<string, number>;
  conditionFactors: Record<Condition, number>;
  scrapValueShare: number;
  /** SAMPLE: extra INR per kg for cable sold whole instead of burnt. */
  unburntCableBonusPerKg: number;
}

export interface PriceInput {
  category: string;
  modelKey?: string | number | null;
  isWorking: boolean;
  condition?: Condition | null;
  weightKg: number;
  quantity?: number;
}

export interface MaterialLine {
  material: string;
  kg: number;
  inrPerKg: number;
  valueInr: number;
}

export interface PriceEstimate {
  estimateInr: number;
  method: PricingMethod;
  /** Shown to the worker so the method is visible. */
  breakdown:
    | { kind: 'resale'; basePriceInr: number; source: 'model' | 'category'; conditionFactor: number; quantity: number }
    | { kind: 'scrap'; materials: MaterialLine[]; grossInr: number; share: number; unburntBonusInr: number };
}

/** Round half away from zero to whole rupees, robust to float noise (matches SQL round()). */
export function roundInr(x: number): number {
  const clean = Number(x.toFixed(6));
  return Math.sign(clean) * Math.round(Math.abs(clean));
}

export function estimatePrice(input: PriceInput, t: PricingTables): PriceEstimate {
  const cat = t.categories[input.category];
  const qty = Math.max(input.quantity ?? 1, 1);

  if (input.isWorking && cat?.reusable) {
    const key = input.modelKey === null || input.modelKey === undefined ? null : String(input.modelKey);
    let base: number | undefined;
    let source: 'model' | 'category' = 'model';
    if (key !== null && t.modelCategory[key] === input.category) base = t.resaleByModel[key];
    if (base === undefined) {
      base = t.resaleByCategory[input.category];
      source = 'category';
    }
    if (base !== undefined) {
      const factor = t.conditionFactors[input.condition ?? 'fair'] ?? 0.7;
      return {
        estimateInr: roundInr(base * factor * qty),
        method: 'resale',
        breakdown: { kind: 'resale', basePriceInr: base, source, conditionFactor: factor, quantity: qty },
      };
    }
  }

  const comp = t.composition[input.category] ?? {};
  const materials: MaterialLine[] = Object.entries(comp).map(([material, share]) => {
    const kg = share * input.weightKg;
    const inrPerKg = t.materialRates[material] ?? 0;
    return { material, kg, inrPerKg, valueInr: kg * inrPerKg };
  });
  const perKg = Object.entries(comp).reduce((s, [m, share]) => s + share * (t.materialRates[m] ?? 0), 0);
  const gross = perKg * input.weightKg;
  const bonus = input.category === 'cable' ? input.weightKg * (t.unburntCableBonusPerKg ?? 0) : 0;
  return {
    estimateInr: roundInr(gross * t.scrapValueShare + bonus),
    method: 'scrap',
    breakdown: { kind: 'scrap', materials, grossInr: gross, share: t.scrapValueShare, unburntBonusInr: bonus },
  };
}

/** Waste hierarchy: reuse > repair > (refurbish) > recycle. Mirrors public.recommend_route(). */
export function recommendRoute(cat: CategoryInfo, isWorking: boolean, isRepairable: boolean): Route {
  if (isWorking && cat.reusable) return 'reuse';
  if (isRepairable && cat.repairable) return 'repair';
  return 'recycle';
}

/** Minimum allowed bid (server enforces the same rule). */
export function minimumBid(fairEstimateInr: number, minBidRatio = 0.8): number {
  return Math.max(1, Math.ceil(Number((fairEstimateInr * minBidRatio).toFixed(6))));
}

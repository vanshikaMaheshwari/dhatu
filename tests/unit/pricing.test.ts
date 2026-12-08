import { describe, expect, it } from 'vitest';
import { estimatePrice, minimumBid, recommendRoute, roundInr } from '../../src/shared/pricing';
import { pricingTablesFromConfig } from '../../src/shared/config-tables';

const t = pricingTablesFromConfig();

describe('estimatePrice: working devices use the buyback table', () => {
  it('uses the exact model price in good condition', () => {
    const r = estimatePrice({ category: 'phone', modelKey: 'SM-S938', isWorking: true, condition: 'good', weightKg: 0.2 }, t);
    expect(r).toMatchObject({ estimateInr: 75000, method: 'resale' });
    expect(r.breakdown).toMatchObject({ kind: 'resale', source: 'model', conditionFactor: 1 });
  });

  it('applies the condition factor and quantity', () => {
    expect(estimatePrice({ category: 'phone', modelKey: 'SM-S938', isWorking: true, condition: 'fair', weightKg: 0.2 }, t).estimateInr).toBe(52500);
    expect(estimatePrice({ category: 'phone', modelKey: 'SM-S938', isWorking: true, condition: 'poor', weightKg: 0.4, quantity: 2 }, t).estimateInr).toBe(67500);
  });

  it('treats a missing condition as fair', () => {
    expect(estimatePrice({ category: 'phone', modelKey: 'A2633', isWorking: true, weightKg: 0.2 }, t).estimateInr).toBe(18900);
  });

  it('falls back to the category price when the model is unknown', () => {
    const r = estimatePrice({ category: 'phone', modelKey: null, isWorking: true, condition: 'fair', weightKg: 0.2 }, t);
    expect(r.estimateInr).toBe(1050);
    expect(r.breakdown).toMatchObject({ source: 'category' });
  });

  it('ignores a model that belongs to a different category', () => {
    const r = estimatePrice({ category: 'laptop', modelKey: 'A2633', isWorking: true, condition: 'fair', weightKg: 2 }, t);
    expect(r.estimateInr).toBe(4200);
  });
});

describe('estimatePrice: dead or non-reusable items use scrap value', () => {
  it('prices a dead phone from material composition', () => {
    // 0.2 kg x 289.8 INR/kg gross x 0.7 share = 40.57 -> 41
    const r = estimatePrice({ category: 'phone', isWorking: false, weightKg: 0.2 }, t);
    expect(r).toMatchObject({ estimateInr: 41, method: 'scrap' });
  });

  it('prices cables by copper and plastic content, plus the unburnt-cable bonus', () => {
    // 10 kg x (0.4 x 720 + 0.6 x 22) x 0.7 = 2108.4, + 10 kg x Rs 15 bonus = 2258.4 -> 2258
    const r = estimatePrice({ category: 'cable', isWorking: false, weightKg: 10 }, t);
    expect(r.estimateInr).toBe(2258);
    if (r.breakdown.kind !== 'scrap') throw new Error('expected scrap');
    expect(r.breakdown.unburntBonusInr).toBe(150);
  });

  it('gives the unburnt bonus to cable only', () => {
    const r = estimatePrice({ category: 'charger', isWorking: false, weightKg: 10 }, t);
    if (r.breakdown.kind !== 'scrap') throw new Error('expected scrap');
    expect(r.breakdown.unburntBonusInr).toBe(0);
    expect(estimatePrice({ category: 'cable', isWorking: false, weightKg: 10 }, { ...t, unburntCableBonusPerKg: 0 }).estimateInr).toBe(2108);
  });

  it('never resells batteries even if they "work"', () => {
    const r = estimatePrice({ category: 'battery_li', isWorking: true, weightKg: 2 }, t);
    expect(r).toMatchObject({ estimateInr: 126, method: 'scrap' });
  });

  it('lists each material in the breakdown so the method is visible', () => {
    const r = estimatePrice({ category: 'cable', isWorking: false, weightKg: 1 }, t);
    if (r.breakdown.kind !== 'scrap') throw new Error('expected scrap');
    expect(r.breakdown.materials.map((m) => m.material).sort()).toEqual(['copper', 'plastic']);
  });
});

describe('route recommendation follows the waste hierarchy', () => {
  it('reuse > repair > recycle', () => {
    expect(recommendRoute(t.categories.phone, true, false)).toBe('reuse');
    expect(recommendRoute(t.categories.phone, false, true)).toBe('repair');
    expect(recommendRoute(t.categories.phone, false, false)).toBe('recycle');
    expect(recommendRoute(t.categories.cable, true, true)).toBe('recycle');
    expect(recommendRoute(t.categories.charger, false, true)).toBe('recycle');
  });
});

describe('helpers', () => {
  it('rounds half away from zero, ignoring float noise', () => {
    expect(roundInr(40.5)).toBe(41);
    expect(roundInr(0.1 * 3 * 1000 + 0.5)).toBe(301);
  });

  it('computes the 80% bid floor, rounding up', () => {
    expect(minimumBid(1050)).toBe(840);
    expect(minimumBid(41)).toBe(33);
    expect(minimumBid(1000, 0.8)).toBe(800);
  });
});

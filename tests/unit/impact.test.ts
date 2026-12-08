import { describe, expect, it } from 'vitest';
import { computeImpact, impactTablesFromConfig, roundTo } from '../../src/shared/impact';
import { computeBadges, normaliseWorkerImpact } from '../../src/shared/badges';

const t = impactTablesFromConfig();

describe('computeImpact (ESTIMATE)', () => {
  it('splits a recycled lot into materials and sums CO2e from the material factors', () => {
    // 10 kg cable: copper 4 kg x 2.5 + plastic 6 kg x 1.2 = 17.2 kg CO2e
    const i = computeImpact({ category: 'cable', route: 'recycle', weightKg: 10 }, t);
    expect(i).toEqual({
      label: 'ESTIMATE', basis: 'recycle', materials: { copper: 4, plastic: 6 },
      materials_kg: 10, co2e_kg: 17.2, cable_unburnt_kg: 10, battery_kg: 0,
    });
  });

  it('counts avoided manufacture (not materials) for a device kept in use', () => {
    const i = computeImpact({ category: 'phone', route: 'reuse', weightKg: 0.4, quantity: 2 }, t);
    expect(i.basis).toBe('reuse');
    expect(i.co2e_kg).toBe(100); // 2 phones x 50 kg
    expect(i.materials_kg).toBe(0.4);
    expect(i.battery_kg).toBe(0.08);
    expect(i.cable_unburnt_kg).toBe(0);
  });

  it('falls back to the recycle basis when a category has no reuse factor', () => {
    const i = computeImpact({ category: 'battery_li', route: 'reuse', weightKg: 2 }, t);
    expect(i).toMatchObject({ basis: 'recycle', co2e_kg: 4, battery_kg: 2 });
  });

  it('a dead phone sent to recycling uses the material factors', () => {
    // 0.2 kg x (0.25x3 + 0.2x1.2 + 0.15x0.3 + 0.1x8 + 0.05x1.5 + 0.2x2 + 0.05x2.5) = 0.2 x 2.435 = 0.487 -> 0.49
    expect(computeImpact({ category: 'phone', route: 'recycle', weightKg: 0.2 }, t).co2e_kg).toBe(0.49);
  });

  it('unknown categories give zero, never NaN', () => {
    expect(computeImpact({ category: 'nope', route: 'recycle', weightKg: 3 }, t)).toMatchObject({ materials_kg: 0, co2e_kg: 0 });
  });

  it('roundTo rounds half away from zero despite float noise', () => {
    expect(roundTo(0.0005, 3)).toBe(0.001);
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(-2.5, 0)).toBe(-3);
  });
});

describe('badges', () => {
  const zero = normaliseWorkerImpact({});
  it('none earned for a new worker, with progress', () => {
    const b = computeBadges(zero);
    expect(b.every((x) => !x.earned)).toBe(true);
    expect(b.find((x) => x.id === 'unburnt_cable')).toMatchObject({ current: 0, target: 5 });
  });

  it('earns the clean-cable badge at 5 kg of cable sold unburnt', () => {
    const w = normaliseWorkerImpact({ lots_sold: 2, cable_unburnt_kg: '5.000', full_checklist_lots: 2 });
    const b = Object.fromEntries(computeBadges(w).map((x) => [x.id, x]));
    expect(b.unburnt_cable.earned).toBe(true);
    expect(b.first_sale.earned).toBe(true);
    expect(b.safety_star).toMatchObject({ earned: false, current: 2 });
    expect(b.ten_lots.earned).toBe(false);
  });

  it('caps progress at the target', () => {
    const w = normaliseWorkerImpact({ lots_sold: 40 });
    expect(computeBadges(w).find((x) => x.id === 'ten_lots')).toMatchObject({ earned: true, current: 10 });
  });
});

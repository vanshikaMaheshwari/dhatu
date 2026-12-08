import { describe, expect, it } from 'vitest';
import { pdfSafe, receiptRows, rs, shareText } from '../../src/lib/receipt';
import type { Receipt } from '../../src/lib/trading';

const base: Receipt = {
  receipt_no: 'DH-261207-ABC123', sold_at: '2026-12-07T06:30:00.000Z', method: 'bid', price_inr: 1150,
  fair_estimate_inr: 1300, lot_id: 'lot-1', category: 'cable', category_name: 'Wires and cables', model_text: 'Copper cable',
  weight_kg: 8.5, quantity: 1, is_hazardous: false, route: 'recycle', ward_name: 'Seelampur', record_hash: 'ab'.repeat(32),
  chain_seq: 4, cable_unburnt_kg: 8.5, impact: null, seller_name: 'Salma (demo)', seller_ref: '1A2B3C4D',
  buyer_name: 'Yamuna Green Recyclers (demo)', buyer_reg_no: 'CPCB-EWM-DEMO-0001', buyer_kind: 'recycler',
};
const value = (r: Receipt, label: string) => receiptRows(r).rows.find((x) => x.label === label)?.value;

describe('receipt content', () => {
  it('shows amounts as Rs. (the PDF font has no ₹ glyph)', () => {
    expect(rs(52500)).toBe('Rs. 52,500');
    expect(receiptRows(base)).toMatchObject({ price: 'Rs. 1,150', fair: 'Rs. 1,300' });
  });

  it('includes seller, buyer registration, ward, IST time and the unburnt-cable figure', () => {
    expect(value(base, 'Seller')).toBe('Salma (demo) (ID 1A2B3C4D)');
    expect(value(base, 'Buyer registration')).toBe('CPCB-EWM-DEMO-0001');
    expect(value(base, 'Date')).toMatch(/12:00 pm IST$/i);
    expect(value(base, 'Cable sold unburnt')).toBe('8.5 kg (open burning avoided)');
    expect(value(base, 'Handling')).toBeUndefined();
  });

  it('names the item once when the model is just the category', () => {
    expect(value(base, 'Item')).toBe('Copper cable (Wires and cables)');
    expect(value({ ...base, model_text: 'Wires and cables' }, 'Item')).toBe('Wires and cables');
  });

  it('marks hazardous lots and the fallback method', () => {
    const r = { ...base, is_hazardous: true, method: 'fallback' as const, cable_unburnt_kg: 0 };
    expect(value(r, 'Handling')).toMatch(/Hazardous/);
    expect(value(r, 'How it was sold')).toBe('Sure buyer (fallback)');
    expect(value(r, 'Cable sold unburnt')).toBeUndefined();
  });

  it('shows the impact ESTIMATE: materials + CO2e when recycled, avoided manufacture when reused', () => {
    const recycled = { ...base, impact: { label: 'ESTIMATE', basis: 'recycle', materials: { copper: '3.4' }, materials_kg: '8.500', co2e_kg: '14.62', cable_unburnt_kg: '8.5', battery_kg: 0 } };
    expect(value(recycled, 'Impact (estimate)')).toBe('About 8.5 kg of materials recovered, 14.6 kg CO2e avoided');
    const phone = { ...base, impact: { label: 'ESTIMATE', basis: 'reuse', materials: {}, materials_kg: 0.2, co2e_kg: 50, cable_unburnt_kg: 0, battery_kg: 0.04 } };
    expect(value(phone, 'Impact (estimate)')).toMatch(/Device kept in use: about 50 kg CO2e/);
    expect(value(phone, 'Battery handed over')).toMatch(/^0.04 kg of lithium cells/);
    expect(value(base, 'Impact (estimate)')).toBeUndefined();
  });

  it('replaces text the PDF font cannot draw (e.g. Devanagari) with a fallback', () => {
    expect(pdfSafe('सलमा', 'Dhatu worker')).toBe('Dhatu worker');
    expect(pdfSafe('Café Ltd')).toBe('Café Ltd');
    expect(value({ ...base, seller_name: 'सलमा' }, 'Seller')).toBe('Dhatu worker (ID 1A2B3C4D)');
  });

  it('WhatsApp text summarises the sale with the record hash', () => {
    const txt = shareText(base);
    expect(txt).toContain('DH-261207-ABC123');
    expect(txt).toContain('Rs. 1,150');
    expect(txt).toContain(`#${'ab'.repeat(6)}`);
    expect(txt.toLowerCase()).not.toContain('blockchain');
  });
});

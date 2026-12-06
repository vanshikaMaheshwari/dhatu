import { describe, expect, it } from 'vitest';
import { csvCell, eprCsv, toCsv, type EprCsvRow } from '../../src/shared/csv';

describe('CSV', () => {
  it('quotes commas, quotes and newlines (RFC 4180)', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe('');
  });

  it('neutralises spreadsheet formulas but keeps negative numbers', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+91 98')).toBe("'+91 98");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-12.5')).toBe('-12.5');
    expect(csvCell(-3)).toBe('-3');
  });

  it('uses CRLF line endings with a header row', () => {
    expect(toCsv([{ a: 1 }], [{ header: 'a', value: (r) => r.a }])).toBe('a\r\n1\r\n');
  });

  it('EPR export has date, weight, category, lot hash, seller ID and location', () => {
    const row: EprCsvRow = {
      purchase_date: '2026-12-07', receipt_no: 'DH-261207-ABC123', lot_id: 'l1', category: 'cable', quantity: 1,
      weight_kg: '8.5', price_inr: '1200', method: 'bid', is_hazardous: false, lot_hash: 'f'.repeat(64),
      seller_id: 'u1', ward: 'Seelampur', lat: '28.6705', lng: '77.269',
    };
    const [header, line] = eprCsv([row]).trim().split('\r\n');
    expect(header).toBe('date,receipt_no,lot_id,category,quantity,weight_kg,price_inr,method,hazardous,lot_hash,seller_id,ward,lat,lng');
    expect(line).toBe(`2026-12-07,DH-261207-ABC123,l1,cable,1,8.500,1200.00,bid,no,${'f'.repeat(64)},u1,Seelampur,28.670500,77.269000`);
  });

  it('leaves location blank when the lot had no GPS', () => {
    const line = eprCsv([{
      purchase_date: '2026-12-07', receipt_no: 'R', lot_id: 'l', category: 'charger', quantity: 2, weight_kg: 1,
      price_inr: 10, method: 'fallback', is_hazardous: false, lot_hash: 'h', seller_id: 's', ward: null, lat: null, lng: null,
    }]).trim().split('\r\n')[1];
    expect(line.endsWith(',s,,,')).toBe(true);
  });
});

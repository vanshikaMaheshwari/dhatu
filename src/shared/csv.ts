// CSV for EPR / CPCB procurement reporting. RFC 4180 quoting, CRLF line ends,
// and protection against spreadsheet formula injection (a cell starting with
// = + - @ or a tab/CR is prefixed with an apostrophe), except plain numbers.

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | null | undefined;
}

const NUMERIC = /^-?\d+(\.\d+)?$/;

export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.value(r))).join(','));
  return lines.join('\r\n') + '\r\n';
}

/** Columns required for EPR reporting: date, weight, category, lot hash, seller ID, location. */
export interface EprCsvRow {
  purchase_date: string;
  receipt_no: string;
  lot_id: string;
  category: string;
  quantity: number;
  weight_kg: number | string;
  price_inr: number | string;
  method: string;
  is_hazardous: boolean;
  lot_hash: string;
  seller_id: string;
  ward: string | null;
  lat: number | string | null;
  lng: number | string | null;
}

export const EPR_COLUMNS: CsvColumn<EprCsvRow>[] = [
  { header: 'date', value: (r) => r.purchase_date },
  { header: 'receipt_no', value: (r) => r.receipt_no },
  { header: 'lot_id', value: (r) => r.lot_id },
  { header: 'category', value: (r) => r.category },
  { header: 'quantity', value: (r) => r.quantity },
  { header: 'weight_kg', value: (r) => Number(r.weight_kg).toFixed(3) },
  { header: 'price_inr', value: (r) => Number(r.price_inr).toFixed(2) },
  { header: 'method', value: (r) => r.method },
  { header: 'hazardous', value: (r) => (r.is_hazardous ? 'yes' : 'no') },
  { header: 'lot_hash', value: (r) => r.lot_hash },
  { header: 'seller_id', value: (r) => r.seller_id },
  { header: 'ward', value: (r) => r.ward },
  { header: 'lat', value: (r) => (r.lat === null ? null : Number(r.lat).toFixed(6)) },
  { header: 'lng', value: (r) => (r.lng === null ? null : Number(r.lng).toFixed(6)) },
];

export const eprCsv = (rows: EprCsvRow[]) => toCsv(rows, EPR_COLUMNS);

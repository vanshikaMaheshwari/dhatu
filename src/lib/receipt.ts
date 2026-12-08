// PDF receipt (jsPDF, loaded on demand) and sharing to WhatsApp.
//
// jsPDF's built-in fonts only cover Latin-1, and it cannot shape Devanagari,
// so the PDF is in English with "Rs." amounts. Any text outside Latin-1
// (e.g. a Hindi display name) is replaced by a safe fallback.
import type { Receipt } from './trading';
import { toLotImpact } from './impact';

const INK = '#2C2C2A';
const GREEN = '#27500A';
const GREEN_SOFT = '#EAF3DE';
const MARIGOLD = '#FAC775';
const MUTED = '#5F5E5A';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const rs = (v: number | string) => `Rs. ${inr.format(Number(v))}`;

/** Latin-1 only; otherwise the fallback. */
export function pdfSafe(s: string | null | undefined, fallback = '-'): string {
  if (!s) return fallback;
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7E\xA0-\xFF]*$/.test(s) ? s : fallback;
}

/** 1 decimal, or 2 below 1 kg so a phone's few grams do not show as 0. */
const kg1 = (v: number) => {
  const d = Math.abs(v) < 1 ? 100 : 10;
  return (Math.round(v * d) / d).toLocaleString('en-IN');
};

const METHOD: Record<Receipt['method'], string> = {
  bid: 'Best offer accepted',
  fallback: 'Sure buyer (fallback)',
  repair: 'Sent to repairer',
};

/** "Galaxy S25 Ultra (Smartphone)", or just the category when there is no separate model name. */
function itemLabel(r: Receipt): string {
  const model = pdfSafe(r.model_text, r.category_name);
  return model.trim().toLowerCase() === r.category_name.trim().toLowerCase() ? r.category_name : `${model} (${r.category_name})`;
}

export interface ReceiptRow {
  label: string;
  value: string;
}

/** The receipt's content, independent of layout (unit-tested). */
export function receiptRows(r: Receipt): { rows: ReceiptRow[]; price: string; fair: string } {
  const date = new Date(r.sold_at);
  const when = date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const rows: ReceiptRow[] = [
    { label: 'Receipt no.', value: r.receipt_no },
    { label: 'Date', value: `${when} IST` },
    { label: 'Seller', value: `${pdfSafe(r.seller_name, 'Dhatu worker')} (ID ${r.seller_ref})` },
    { label: 'Buyer', value: pdfSafe(r.buyer_name, 'Registered buyer') },
  ];
  if (r.buyer_reg_no) rows.push({ label: 'Buyer registration', value: pdfSafe(r.buyer_reg_no) });
  rows.push(
    { label: 'Item', value: itemLabel(r) },
    { label: 'Quantity / weight', value: `${r.quantity} / ${Number(r.weight_kg).toFixed(3)} kg` },
    { label: 'Ward', value: pdfSafe(r.ward_name, 'Not recorded') },
    { label: 'How it was sold', value: METHOD[r.method] },
  );
  if (r.is_hazardous) rows.push({ label: 'Handling', value: 'Hazardous (batteries): stored and handed over safely' });
  if (Number(r.cable_unburnt_kg) > 0) {
    rows.push({ label: 'Cable sold unburnt', value: `${Number(r.cable_unburnt_kg).toFixed(1)} kg (open burning avoided)` });
  }
  const impact = toLotImpact(r.impact);
  if (impact) {
    if (impact.basis === 'reuse') {
      rows.push({ label: 'Impact (estimate)', value: `Device kept in use: about ${kg1(impact.co2e_kg)} kg CO2e of new manufacturing avoided` });
    } else {
      rows.push({ label: 'Impact (estimate)', value: `About ${kg1(impact.materials_kg)} kg of materials recovered, ${kg1(impact.co2e_kg)} kg CO2e avoided` });
    }
    if (impact.battery_kg > 0) rows.push({ label: 'Battery handed over', value: `${kg1(impact.battery_kg)} kg of lithium cells, handed over intact (not burnt or dumped)` });
  }
  return { rows, price: rs(r.price_inr), fair: rs(r.fair_estimate_inr) };
}

export function receiptFileName(r: Receipt) {
  return `dhatu-receipt-${r.receipt_no}.pdf`;
}

export function shareText(r: Receipt, verifyUrl?: string): string {
  const item = r.model_text ?? r.category_name;
  return [
    `Dhatu receipt ${r.receipt_no}`,
    `${item}, ${Number(r.weight_kg).toFixed(2)} kg, sold for ${rs(r.price_inr)} to ${r.buyer_name ?? 'a registered buyer'}.`,
    `Verified record #${r.record_hash.slice(0, 12)}`,
    verifyUrl ? verifyUrl : '',
  ].filter(Boolean).join('\n');
}

export async function buildReceiptPdf(r: Receipt): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const W = doc.internal.pageSize.getWidth();
  const M = 10;
  const { rows, price, fair } = receiptRows(r);

  // Header bar
  doc.setFillColor(GREEN);
  doc.rect(0, 0, W, 22, 'F');
  doc.setTextColor(GREEN_SOFT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('Dhatu', M, 14);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text('Sale receipt', W - M, 14, { align: 'right' });

  // Price band: marigold with ink outline
  let y = 30;
  doc.setDrawColor(INK);
  doc.setLineWidth(0.8);
  doc.setFillColor(MARIGOLD);
  doc.roundedRect(M, y, W - 2 * M, 24, 2.5, 2.5, 'FD');
  doc.setTextColor(INK);
  doc.setFontSize(10);
  doc.text('Agreed price (paid by buyer on pickup)', M + 5, y + 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(price, M + 5, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Fair estimate: ${fair}`, W - M - 5, y + 18, { align: 'right' });

  // Details table
  y += 32;
  doc.setFontSize(10);
  for (const row of rows) {
    doc.setTextColor(MUTED);
    doc.text(row.label, M, y);
    doc.setTextColor(INK);
    const lines = doc.splitTextToSize(row.value, W - 2 * M - 42) as string[];
    doc.text(lines, M + 42, y);
    y += 6 * lines.length + 1;
  }

  // Tamper-evident record stamp
  y += 3;
  doc.setDrawColor(GREEN);
  doc.setLineWidth(0.6);
  doc.setFillColor(GREEN_SOFT);
  doc.roundedRect(M, y, W - 2 * M, 24, 2, 2, 'FD');
  doc.setTextColor(GREEN);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Tamper-evident record (entry #${r.chain_seq})`, M + 4, y + 6);
  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.text(r.record_hash.slice(0, 32), M + 4, y + 12);
  doc.text(r.record_hash.slice(32), M + 4, y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('SHA-256 of the previous record + this lot + its photos. Any later edit changes it.', M + 4, y + 21);

  // Footer
  doc.setTextColor(MUTED);
  doc.setFontSize(7.5);
  const foot = doc.internal.pageSize.getHeight() - 12;
  doc.text('Prices are SAMPLE DATA for a demo. No real payment was processed by Dhatu.', M, foot);
  doc.text('Buyer can use this record as sourcing evidence for EPR / CPCB reporting.', M, foot + 4);
  doc.text('Impact figures are estimates (method shown in the app). They are not carbon credits.', M, foot - 4);

  return doc.output('blob');
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Share the receipt: the native share sheet with the PDF attached when the
 * phone supports it (WhatsApp appears there), otherwise a wa.me link with a
 * text summary. Returns which path was used.
 */
export async function shareReceipt(r: Receipt): Promise<'native' | 'whatsapp' | 'cancelled'> {
  // TODO(milestone 7): add the public /verify link once that page exists.
  const text = shareText(r);
  try {
    const blob = await buildReceiptPdf(r);
    const file = new File([blob], receiptFileName(r), { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `Dhatu receipt ${r.receipt_no}`, text });
      return 'native';
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'cancelled';
    // Fall through to the wa.me link.
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'whatsapp';
}

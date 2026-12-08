// Pure text -> device matching. No browser APIs, fully unit-tested.
//
// Labels and Settings screens show either a printed model number
// ("SM-S938B/DS", "Model A2633") or a marketing name ("Redmi Note 13 Pro").
// OCR often confuses look-alike characters, so code matching folds them
// (O->0, I/L->1, S->5, B->8, Z->2) on BOTH sides before comparing.

export interface ModelEntry {
  /** DB id as string, or model code when using bundled data */
  key: string;
  code: string;
  match: 'code' | 'name';
  brand: string;
  name: string;
  category: string;
}

export interface MatchResult {
  category: string | null;
  model: ModelEntry | null;
  /** 0..1 */
  confidence: number;
  /** what matched, for transparency */
  evidence: string | null;
}

const CONFUSABLE: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' };

/** Uppercase, drop separators, fold OCR look-alikes. */
export function foldCode(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/[A-Z]/g, (c) => CONFUSABLE[c] ?? c);
}

function normName(s: string): string {
  return ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

/** Candidate code tokens: single tokens and adjacent pairs ("SM S938B"). */
function codeCandidates(text: string): string[] {
  const tokens = text.split(/[\s/,;:()[\]|]+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    out.push(foldCode(tokens[i]));
    if (i + 1 < tokens.length) out.push(foldCode(tokens[i] + tokens[i + 1]));
  }
  return out.filter((t) => t.length >= 4);
}

const CATEGORY_HINTS: { category: string; re: RegExp }[] = [
  { category: 'battery_li', re: /\b(li[- ]?ion|lithium|li[- ]?po|battery|mah|\d+(\.\d+)?\s?wh)\b/i },
  { category: 'charger', re: /\b(charger|adapter|adaptor|power supply|output\s*:?\s*\d+(\.\d+)?\s?v)\b/i },
  { category: 'laptop', re: /\b(laptop|notebook|macbook|thinkpad|ideapad|inspiron|vivobook|aspire)\b/i },
  { category: 'tablet', re: /\b(tablet|ipad|galaxy tab)\b/i },
  { category: 'crt_tv', re: /\b(crt|picture tube|colou?r television)\b/i },
  { category: 'small_appliance', re: /\b(mixer|grinder|ceiling fan|table fan|iron|kettle|toaster)\b/i },
  { category: 'phone', re: /\b(imei|android|smartphone|model number|galaxy|iphone|redmi|realme|vivo|oppo|oneplus)\b/i },
  // Printed cable jackets, e.g. "FR PVC INSULATED COPPER CABLE 1.5 SQ.MM"
  { category: 'cable', re: /\b(cables?|wires?|sq\.?\s?mm|copper conductor|insulated)\b/i },
];

/**
 * Finds the best device match in OCR text.
 * Prefers code matches, then name matches; longer patterns win (so
 * "Redmi Note 13 Pro" beats "Redmi Note 13").
 */
export function matchDeviceText(text: string, models: ModelEntry[]): MatchResult {
  const clean = text ?? '';
  if (!clean.trim()) return { category: null, model: null, confidence: 0, evidence: null };

  const candidates = codeCandidates(clean);
  const codeHits = models
    .filter((m) => m.match === 'code')
    .filter((m) => {
      const p = foldCode(m.code);
      return p.length >= 4 && candidates.some((c) => c.startsWith(p));
    })
    .sort((a, b) => foldCode(b.code).length - foldCode(a.code).length);
  if (codeHits.length) {
    const m = codeHits[0];
    return { category: m.category, model: m, confidence: 0.9, evidence: m.code };
  }

  const text2 = normName(clean);
  const nameHits = models
    .filter((m) => m.match === 'name')
    .filter((m) => text2.includes(normName(m.code)))
    .sort((a, b) => b.code.length - a.code.length);
  if (nameHits.length) {
    const m = nameHits[0];
    return { category: m.category, model: m, confidence: 0.8, evidence: m.code };
  }

  for (const h of CATEGORY_HINTS) {
    const hit = clean.match(h.re);
    if (hit) return { category: h.category, model: null, confidence: 0.4, evidence: hit[0] };
  }
  return { category: null, model: null, confidence: 0, evidence: null };
}

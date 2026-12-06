import type { ProcessedPhoto } from '../../../lib/photo';
import type { DeviceGuess } from '../../../device-id/identifyDevice';
import type { Condition } from '../../../shared/pricing';
import type { CategoryRow } from '../../../lib/pricingData';

export type Step = 'photo' | 'confirm' | 'works' | 'price' | 'safety' | 'review' | 'done';

/** Header progress segment (0-4): photo, works?, price, safety, sell. */
export const PROGRESS: Record<Step, number> = {
  photo: 0, confirm: 0, works: 1, price: 2, safety: 3, review: 4, done: 4,
};

export interface Draft {
  photo: ProcessedPhoto | null;
  labelPhoto: ProcessedPhoto | null;
  /** original files, used only for on-device OCR, never uploaded */
  ocrSource: Blob | null;
  guess: DeviceGuess | null;
  category: string | null;
  modelKey: string | null;
  modelText: string;
  isWorking: boolean | null;
  isRepairable: boolean | null;
  condition: Condition | null;
  quantity: number;
  weightKg: number | null;
  weightTouched: boolean;
  checklist: Record<string, boolean>;
}

export const EMPTY_DRAFT: Draft = {
  photo: null, labelPhoto: null, ocrSource: null, guess: null,
  category: null, modelKey: null, modelText: '',
  isWorking: null, isRepairable: null, condition: null,
  quantity: 1, weightKg: null, weightTouched: false, checklist: {},
};

/** Batteries, cables and CRTs are never resold or repaired: skip "Does it work?". */
export function asksIfWorks(cat: CategoryRow | undefined): boolean {
  return !!cat && (cat.reusable || cat.repairable);
}

/** Estimated weight from the category's typical unit weight, until the worker edits it. */
export function estimatedWeight(cat: CategoryRow | undefined, quantity: number): number {
  if (!cat) return 1;
  const unit = (Number(cat.typical_kg_min) + Number(cat.typical_kg_max)) / 2;
  return Math.round(unit * quantity * 100) / 100;
}

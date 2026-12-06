// identifyDevice(image) -> { category, model, confidence }
//
// The stable interface the rest of the app uses. Today it is OCR + a
// model-code lookup table; a trained image classifier can replace or
// complement it later by implementing DeviceRecognizer.
import { matchDeviceText, type ModelEntry } from './match';

export interface DeviceGuess {
  category: string | null;
  model: { key: string; name: string; brand: string } | null;
  /** 0..1. Below ~0.5 the UI asks the worker to pick. */
  confidence: number;
  /** raw OCR text (kept on the device, never uploaded) */
  text: string;
  evidence: string | null;
}

/** Anything that can turn an image into text (OCR) or a direct guess (future image model). */
export interface DeviceRecognizer {
  recognizeText(image: Blob): Promise<string>;
}

export async function identifyDevice(
  image: Blob,
  models: ModelEntry[],
  recognizer: DeviceRecognizer,
): Promise<DeviceGuess> {
  let text = '';
  try {
    text = await recognizer.recognizeText(image);
  } catch {
    // OCR failure is not fatal: the worker just picks the category.
    return { category: null, model: null, confidence: 0, text: '', evidence: null };
  }
  const m = matchDeviceText(text, models);
  return {
    category: m.category,
    model: m.model ? { key: m.model.key, name: m.model.name, brand: m.model.brand } : null,
    confidence: m.confidence,
    text,
    evidence: m.evidence,
  };
}

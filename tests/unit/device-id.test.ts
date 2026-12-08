import { describe, expect, it } from 'vitest';
import pricing from '../../src/config/pricing-sample.json';
import { foldCode, matchDeviceText, type ModelEntry } from '../../src/device-id/match';
import { identifyDevice, type DeviceRecognizer } from '../../src/device-id/identifyDevice';

const models: ModelEntry[] = pricing.models.map((m) => ({
  key: m.code, code: m.code, match: m.match as 'code' | 'name', brand: m.brand, name: m.name, category: m.category,
}));

const name = (text: string) => matchDeviceText(text, models).model?.name ?? null;

describe('matchDeviceText: printed model codes', () => {
  it('reads a Samsung back label', () => {
    const r = matchDeviceText('SAMSUNG\nModel: SM-S938B/DS\nMade in India  IMEI 3519...', models);
    expect(r).toMatchObject({ category: 'phone', confidence: 0.9, evidence: 'SM-S938' });
    expect(r.model?.name).toBe('Galaxy S25 Ultra');
  });

  it('handles a code split by OCR into two tokens', () => {
    expect(name('Model SM S921B')).toBe('Galaxy S24');
  });

  it('tolerates OCR look-alike characters (O/0, I/1, S/5, B/8)', () => {
    expect(name('M0DEL 5M-S9I8B')).toBe('Galaxy S23 Ultra');
    expect(foldCode('SM-S938')).toBe(foldCode('5M-5938'));
  });

  it('reads Apple model numbers from Settings > About', () => {
    expect(name('Model Number  A2633')).toBe('iPhone 13');
    expect(name('Model Number A2337')).toBe('MacBook Air (M1)');
  });

  it('does not match a code buried inside a longer unrelated number', () => {
    expect(name('Serial 99A2633X1')).toBeNull();
  });
});

describe('matchDeviceText: marketing names', () => {
  it('prefers the longest matching name', () => {
    expect(name('Device name\nRedmi Note 13 Pro\nAndroid 14')).toBe('Redmi Note 13 Pro');
    expect(name('Redmi Note 13 5G')).toBe('Redmi Note 13');
  });

  it('is case and punctuation insensitive', () => {
    expect(name('MODEL: MOTO G54 (8GB)')).toBe('moto g54');
  });
});

describe('matchDeviceText: category hints when the model is unknown', () => {
  it.each([
    ['Li-ion Battery 3.85V 4500mAh', 'battery_li'],
    ['Travel Adapter INPUT 100-240V OUTPUT 5V 2A', 'charger'],
    ['Notebook PC  Model X515', 'laptop'],
    ['FR PVC INSULATED COPPER CABLE 1.5 SQ.MM', 'cable'],
    ['1100V multi-strand wire 2.5 sq mm', 'cable'],
  ])('%s -> %s', (text, category) => {
    expect(matchDeviceText(text, models)).toMatchObject({ category, model: null, confidence: 0.4 });
  });

  it('returns nothing for empty or unreadable text', () => {
    expect(matchDeviceText('', models)).toMatchObject({ category: null, confidence: 0 });
    expect(matchDeviceText('~~ ## ..', models)).toMatchObject({ category: null, confidence: 0 });
  });
});

describe('identifyDevice(image) -> {category, model, confidence}', () => {
  const image = new Blob(['fake']);
  const recognizer = (text: string): DeviceRecognizer => ({ recognizeText: async () => text });

  it('returns the clean interface shape', async () => {
    const g = await identifyDevice(image, models, recognizer('SM-A556E/DS'));
    expect(g).toMatchObject({ category: 'phone', model: { key: 'SM-A556', name: 'Galaxy A55', brand: 'Samsung' }, confidence: 0.9 });
  });

  it('treats an OCR failure as "unknown" instead of crashing', async () => {
    const failing: DeviceRecognizer = { recognizeText: async () => { throw new Error('wasm failed'); } };
    expect(await identifyDevice(image, models, failing)).toMatchObject({ category: null, model: null, confidence: 0 });
  });
});

// Tesseract.js recognizer, loaded lazily so the OCR engine (several MB) is
// only downloaded when a worker actually photographs a label.
// Note: Tesseract fetches its WASM core and English language data from a CDN
// on first use. Self-hosting them for full offline use is milestone 6 work.
import type { DeviceRecognizer } from './identifyDevice';

type TesseractWorker = { recognize: (img: Blob) => Promise<{ data: { text: string } }> };

let workerPromise: Promise<TesseractWorker> | null = null;

async function getWorker(): Promise<TesseractWorker> {
  workerPromise ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng') as Promise<TesseractWorker>);
  return workerPromise;
}

export const tesseractRecognizer: DeviceRecognizer = {
  async recognizeText(image: Blob) {
    const worker = await getWorker();
    const { data } = await worker.recognize(image);
    return data.text ?? '';
  },
};

/** Start loading the OCR engine early (e.g. when the photo screen opens). */
export function warmUpOcr() {
  void getWorker().catch(() => {
    workerPromise = null;
  });
}

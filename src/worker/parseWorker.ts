import { parseBundle } from '../parsers/index';
import type { ParsedBundle } from '../types/battery';

export type ParseWorkerRequest = {
  type: 'parse';
  files: Array<{ name: string; file: File }>;
};

export type ParseWorkerResponse =
  | { type: 'progress'; pct: number; stage: string }
  | { type: 'done'; bundle: ParsedBundle }
  | { type: 'error'; message: string };

interface WorkerScope {
  onmessage: ((event: MessageEvent<ParseWorkerRequest>) => void) | null;
  postMessage: (message: ParseWorkerResponse) => void;
}

const workerSelf = self as unknown as WorkerScope;

workerSelf.onmessage = async (event: MessageEvent<ParseWorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'parse') return;

  try {
    const files = msg.files ?? [];
    const total = Math.max(1, files.length);
    const loaded: Array<{ name: string; text: string }> = [];

    for (let i = 0; i < files.length; i++) {
      const { name, file } = files[i];
      const pct = Math.round((i / total) * 25);
      workerSelf.postMessage({ type: 'progress', pct, stage: 'Reading files...' });
      const text = await file.text();
      loaded.push({ name, text });
    }

    workerSelf.postMessage({ type: 'progress', pct: 25, stage: 'Reading files...' });

    const bundle = parseBundle(loaded, (p) => {
      const pct = Math.min(100, Math.max(25, 25 + Math.round(p * 0.75)));
      workerSelf.postMessage({
        type: 'progress',
        pct,
        stage: 'Parsing battery stats...',
      });
    });

    workerSelf.postMessage({ type: 'done', bundle });
  } catch (err) {
    workerSelf.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};

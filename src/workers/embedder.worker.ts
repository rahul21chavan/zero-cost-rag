/// <reference lib="webworker" />
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

/**
 * Runs the sentence-embedding model off the main thread. The model is
 * downloaded once from the Hugging Face Hub and cached by the browser, so
 * later visits work without downloading it again.
 */

export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const BATCH_SIZE = 16;

env.allowLocalModels = false;

export type WorkerRequest = { id: number; type: 'embed'; texts: string[] } | { id: number; type: 'warmup' };

export type WorkerResponse =
  | { id: number; type: 'result'; vectors: Float32Array[] }
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'error'; message: string }
  | { id: -1; type: 'model-progress'; file: string; progress: number }
  | { id: -1; type: 'model-ready' };

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

let extractor: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  extractor ??= (
    pipeline('feature-extraction', MODEL_ID, {
      dtype: 'q8',
      progress_callback: (p: { status: string; file?: string; progress?: number }) => {
        if (p.status === 'progress' && p.file) post({ id: -1, type: 'model-progress', file: p.file, progress: p.progress ?? 0 });
      },
    }) as Promise<FeatureExtractionPipeline>
  ).then((fe) => {
    post({ id: -1, type: 'model-ready' });
    return fe;
  });
  extractor.catch(() => (extractor = null));
  return extractor;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const fe = await getExtractor();
    if (req.type === 'warmup') {
      post({ id: req.id, type: 'result', vectors: [] });
      return;
    }
    const vectors: Float32Array[] = [];
    for (let i = 0; i < req.texts.length; i += BATCH_SIZE) {
      const batch = req.texts.slice(i, i + BATCH_SIZE);
      const output = await fe(batch, { pooling: 'mean', normalize: true });
      const [rows, dims] = output.dims as [number, number];
      const data = output.data as Float32Array;
      for (let r = 0; r < rows; r++) vectors.push(data.slice(r * dims, (r + 1) * dims));
      post({ id: req.id, type: 'progress', done: Math.min(i + BATCH_SIZE, req.texts.length), total: req.texts.length });
    }
    post({ id: req.id, type: 'result', vectors }, vectors.map((v) => v.buffer));
  } catch (err) {
    post({ id: req.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

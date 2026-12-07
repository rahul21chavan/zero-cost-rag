import type { WorkerRequest, WorkerResponse } from '../workers/embedder.worker';

type Pending = {
  resolve: (v: Float32Array[]) => void;
  reject: (e: Error) => void;
  onProgress?: (done: number, total: number) => void;
};

export interface ModelStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  /** Download progress, 0 to 100, while loading. */
  progress: number;
}

/** Promise-based wrapper around the embedding Web Worker. */
export class Embedder {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private fileProgress = new Map<string, number>();

  constructor(private readonly onStatus: (status: ModelStatus) => void) {
    this.worker = new Worker(new URL('../workers/embedder.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => this.handle(e.data);
    this.worker.onerror = (e) => {
      this.onStatus({ state: 'error', progress: 0 });
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'Embedding worker crashed'));
      this.pending.clear();
    };
  }

  private handle(msg: WorkerResponse): void {
    if (msg.type === 'model-progress') {
      this.fileProgress.set(msg.file, msg.progress);
      const values = [...this.fileProgress.values()];
      this.onStatus({ state: 'loading', progress: values.reduce((a, b) => a + b, 0) / values.length });
      return;
    }
    if (msg.type === 'model-ready') {
      this.onStatus({ state: 'ready', progress: 100 });
      return;
    }
    const p = this.pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') p.onProgress?.(msg.done, msg.total);
    else if (msg.type === 'result') {
      this.pending.delete(msg.id);
      p.resolve(msg.vectors);
    } else {
      this.pending.delete(msg.id);
      this.onStatus({ state: 'error', progress: 0 });
      p.reject(new Error(msg.message));
    }
  }

  private request(req: { type: 'embed'; texts: string[] } | { type: 'warmup' }, onProgress?: Pending['onProgress']): Promise<Float32Array[]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  /** Downloads and initialises the model without embedding anything. */
  warmup(): Promise<void> {
    this.onStatus({ state: 'loading', progress: 0 });
    return this.request({ type: 'warmup' }).then(() => undefined);
  }

  embed(texts: string[], onProgress?: Pending['onProgress']): Promise<Float32Array[]> {
    if (texts.length === 0) return Promise.resolve([]);
    return this.request({ type: 'embed', texts }, onProgress);
  }

  async embedOne(text: string): Promise<Float32Array> {
    const [v] = await this.embed([text]);
    return v;
  }

  dispose(): void {
    this.worker.terminate();
  }
}

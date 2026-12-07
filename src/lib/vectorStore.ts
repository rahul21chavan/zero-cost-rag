import { Bm25Index } from './bm25';
import type { Chunk, RetrievalMode, SearchResult } from './types';

/** Dot product. Embeddings are L2-normalised, so this is cosine similarity. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error(`Dimension mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/** Rank-based fusion constant from the Reciprocal Rank Fusion paper (Cormack et al., 2009). */
const RRF_K = 60;

function ranks(scores: number[]): number[] {
  const order = scores.map((s, i) => [s, i] as const).sort((x, y) => y[0] - x[0]);
  const rank = new Array<number>(scores.length);
  order.forEach(([, i], r) => (rank[i] = r));
  return rank;
}

/**
 * In-memory store for chunks and their embeddings, with three ways to search:
 * dense vectors, BM25 keywords, or both fused with Reciprocal Rank Fusion.
 */
export class VectorStore {
  private chunks: Chunk[] = [];
  private vectors: Float32Array[] = [];
  private bm25 = new Bm25Index();

  get size(): number {
    return this.chunks.length;
  }

  add(chunks: Chunk[], vectors: Float32Array[]): void {
    if (chunks.length !== vectors.length) throw new Error('Each chunk needs exactly one vector');
    chunks.forEach((chunk, i) => {
      this.chunks.push(chunk);
      this.vectors.push(vectors[i]);
      this.bm25.add(chunk.text);
    });
  }

  /** Removes all chunks of a document. The keyword index is rebuilt from what remains. */
  removeDocument(docId: string): void {
    const keep = this.chunks.map((c, i) => [c, this.vectors[i]] as const).filter(([c]) => c.docId !== docId);
    this.clear();
    this.add(
      keep.map(([c]) => c),
      keep.map(([, v]) => v),
    );
  }

  clear(): void {
    this.chunks = [];
    this.vectors = [];
    this.bm25 = new Bm25Index();
  }

  search(query: { text: string; vector: Float32Array | null }, k: number, mode: RetrievalMode): SearchResult[] {
    if (this.chunks.length === 0) return [];
    const useVector = mode !== 'keyword' && query.vector !== null;
    const useKeyword = mode !== 'vector';

    const vectorScores = useVector ? this.vectors.map((v) => cosine(query.vector!, v)) : null;
    const keywordScores = useKeyword ? this.bm25.scoreAll(query.text) : null;

    let fused: number[];
    if (vectorScores && keywordScores) {
      const vr = ranks(vectorScores);
      const kr = ranks(keywordScores);
      // A chunk with no keyword match gets no keyword vote, rather than a low-rank one.
      fused = this.chunks.map(
        (_, i) => 1 / (RRF_K + vr[i] + 1) + (keywordScores[i] > 0 ? 1 / (RRF_K + kr[i] + 1) : 0),
      );
    } else {
      fused = (vectorScores ?? keywordScores)!;
    }

    return this.chunks
      .map((chunk, i) => ({
        chunk,
        score: fused[i],
        vectorScore: vectorScores ? vectorScores[i] : null,
        keywordScore: keywordScores ? keywordScores[i] : null,
      }))
      .filter((r) => (mode === 'keyword' ? (r.keywordScore ?? 0) > 0 : true))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

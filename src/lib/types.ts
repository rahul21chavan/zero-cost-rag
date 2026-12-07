/** A page (or the whole file, for formats without pages) of extracted text. */
export interface PageText {
  /** 1-based page number, or null when the format has no pages. */
  page: number | null;
  text: string;
}

export interface ParsedDocument {
  name: string;
  pages: PageText[];
}

export interface Chunk {
  /** Stable id: `${docId}:${index}`. */
  id: string;
  docId: string;
  docName: string;
  page: number | null;
  /** Position of the chunk within its document. */
  index: number;
  text: string;
}

export type RetrievalMode = 'hybrid' | 'vector' | 'keyword';

export interface SearchResult {
  chunk: Chunk;
  /** Final fused score used for ranking (higher is better). */
  score: number;
  /** Cosine similarity between query and chunk, when computed. */
  vectorScore: number | null;
  /** BM25 score, when computed. */
  keywordScore: number | null;
}

export type ChatRole = 'user' | 'assistant';

export interface ChatTurn {
  role: ChatRole;
  content: string;
}

import { NOT_FOUND_ANSWER } from './prompt';
import type { SearchResult } from './types';
import { cosine } from './vectorStore';

export interface ExtractiveOptions {
  /** Most sentences to include in the answer. */
  maxSentences: number;
  /** Sentences less similar to the question than this are ignored. */
  minSimilarity: number;
}

export const DEFAULT_EXTRACTIVE: ExtractiveOptions = { maxSentences: 3, minSimilarity: 0.3 };

/** Splits text into sentences, keeping only ones long enough to carry a fact. */
export function splitSentences(text: string): string[] {
  return (
    text
      .split('\n')
      // Headings are labels, not facts; list markers are noise in a quote.
      .filter((line) => !/^\s*#{1,6}\s/.test(line))
      .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
      .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\[])/))
      .map((s) => s.trim())
      .filter((s) => s.length >= 25)
  );
}

type Embed = (texts: string[]) => Promise<Float32Array[]>;

/**
 * Answers without any LLM: embeds every sentence of the retrieved chunks,
 * keeps the ones closest to the question, and returns them in document order
 * with a citation to the chunk each came from. Every word of the answer is
 * quoted from a source, so it cannot hallucinate; it also cannot synthesise.
 */
export async function extractiveAnswer(
  questionVector: Float32Array,
  results: SearchResult[],
  embed: Embed,
  options: ExtractiveOptions = DEFAULT_EXTRACTIVE,
): Promise<string> {
  const candidates = results.flatMap((r, sourceIndex) =>
    splitSentences(r.chunk.text).map((sentence, order) => ({ sentence, source: sourceIndex + 1, order })),
  );
  if (candidates.length === 0) return NOT_FOUND_ANSWER;

  const vectors = await embed(candidates.map((c) => c.sentence));
  const seen = new Set<string>();
  const picked = candidates
    .map((c, i) => ({ ...c, similarity: cosine(questionVector, vectors[i]) }))
    .filter((c) => c.similarity >= options.minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    // Overlapping chunks repeat sentences; quote each one once.
    .filter((c) => (seen.has(c.sentence) ? false : (seen.add(c.sentence), true)))
    .slice(0, options.maxSentences)
    .sort((a, b) => a.source - b.source || a.order - b.order);

  if (picked.length === 0) return NOT_FOUND_ANSWER;
  return picked.map((c) => `${c.sentence} [${c.source}]`).join(' ');
}

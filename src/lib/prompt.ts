import type { ChatTurn, SearchResult } from './types';

export const NOT_FOUND_ANSWER = "I couldn't find that in the uploaded documents.";

export const SYSTEM_PROMPT = [
  'You are a careful assistant that answers questions using only the numbered sources provided by the user.',
  'Rules:',
  '1. Use only facts stated in the sources. Do not use outside knowledge.',
  '2. After every sentence that uses a source, cite it with its number in square brackets, like [1] or [2][3].',
  `3. If the sources do not contain the answer, reply exactly: "${NOT_FOUND_ANSWER}"`,
  '4. If sources disagree, say so and cite each side.',
  '5. Be concise. Prefer short paragraphs or bullet points.',
].join('\n');

/** Human-readable location of a chunk, e.g. "handbook.pdf, p. 4". */
export function sourceLabel(result: Pick<SearchResult, 'chunk'>): string {
  const { docName, page } = result.chunk;
  return page === null ? docName : `${docName}, p. ${page}`;
}

/** Formats retrieved chunks as numbered sources. Source n is results[n - 1]. */
export function formatSources(results: SearchResult[]): string {
  return results.map((r, i) => `[${i + 1}] (${sourceLabel(r)})\n${r.chunk.text}`).join('\n\n');
}

export function buildUserPrompt(question: string, results: SearchResult[]): string {
  return `Sources:\n\n${formatSources(results)}\n\n---\nQuestion: ${question.trim()}`;
}

/**
 * Builds the message list for the LLM. Earlier turns are kept (without their
 * sources) so follow-up questions read naturally; only the latest question
 * carries the retrieved context.
 */
export function buildMessages(history: ChatTurn[], question: string, results: SearchResult[], maxHistory = 4): ChatTurn[] {
  return [...history.slice(-maxHistory), { role: 'user', content: buildUserPrompt(question, results) }];
}

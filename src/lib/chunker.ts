import type { Chunk, PageText } from './types';

export interface ChunkOptions {
  /** Target maximum characters per chunk. */
  chunkSize: number;
  /** Characters of trailing context repeated at the start of the next chunk. */
  overlap: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { chunkSize: 800, overlap: 150 };

/** Separators tried in order, from the most to the least meaningful boundary. */
const SEPARATORS = ['\n\n', '\n', '. ', '? ', '! ', '; ', ', ', ' '];

/** Collapses runs of spaces and blank lines while keeping paragraph breaks. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\f\v ]+/g, ' ')
    .replace(/ +/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits text into pieces no longer than `max`, preferring paragraph, line,
 * sentence and word boundaries in that order. Separators stay attached to the
 * piece before them so that joining the pieces reproduces the input.
 */
export function splitRecursively(text: string, max: number, separators = SEPARATORS): string[] {
  if (text.length <= max) return text ? [text] : [];
  const [sep, ...rest] = separators;
  if (sep === undefined) {
    // No boundary left: hard cut.
    const out: string[] = [];
    for (let i = 0; i < text.length; i += max) out.push(text.slice(i, i + max));
    return out;
  }
  const parts = text.split(sep);
  if (parts.length === 1) return splitRecursively(text, max, rest);
  const pieces: string[] = [];
  parts.forEach((part, i) => {
    const withSep = i < parts.length - 1 ? part + sep : part;
    if (!withSep) return;
    if (withSep.length <= max) pieces.push(withSep);
    else pieces.push(...splitRecursively(withSep, max, rest));
  });
  return pieces;
}

/**
 * Greedily packs pieces into chunks of at most `chunkSize` characters. Each new
 * chunk starts with up to `overlap` characters of whole pieces from the end of
 * the previous chunk, so a sentence cut at a boundary is still seen in context.
 */
export function packPieces(pieces: string[], { chunkSize, overlap }: ChunkOptions): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let length = 0;

  const flush = () => {
    const text = current.join('').trim();
    if (text) chunks.push(text);
  };

  for (const piece of pieces) {
    if (length + piece.length > chunkSize && current.length > 0) {
      flush();
      // Carry the tail of the previous chunk forward as overlap.
      const carried: string[] = [];
      let carriedLength = 0;
      for (let i = current.length - 1; i >= 0; i--) {
        const p = current[i];
        if (carriedLength + p.length > overlap) break;
        if (carriedLength + p.length + piece.length > chunkSize) break;
        carried.unshift(p);
        carriedLength += p.length;
      }
      current = carried;
      length = carriedLength;
    }
    current.push(piece);
    length += piece.length;
  }
  flush();
  return chunks;
}

/**
 * Turns a document's pages into retrieval chunks. Chunks never cross page
 * boundaries, so every chunk can be cited with an exact page number.
 */
export function chunkDocument(
  docId: string,
  docName: string,
  pages: PageText[],
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): Chunk[] {
  if (options.chunkSize < 50) throw new Error('chunkSize must be at least 50 characters');
  if (options.overlap < 0 || options.overlap >= options.chunkSize) {
    throw new Error('overlap must be between 0 and chunkSize - 1');
  }
  const chunks: Chunk[] = [];
  for (const { page, text } of pages) {
    const clean = normalizeText(text);
    if (!clean) continue;
    const pieces = splitRecursively(clean, options.chunkSize);
    for (const chunkText of packPieces(pieces, options)) {
      const index = chunks.length;
      chunks.push({ id: `${docId}:${index}`, docId, docName, page, index, text: chunkText });
    }
  }
  return chunks;
}

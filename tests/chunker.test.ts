import { describe, expect, it } from 'vitest';
import { chunkDocument, normalizeText, packPieces, splitRecursively } from '../src/lib/chunker';

const sentence = (n: number) => `Sentence number ${n} talks about retrieval.`;

describe('normalizeText', () => {
  it('collapses spaces and extra blank lines but keeps paragraphs', () => {
    expect(normalizeText('a  b\t c\r\n\r\n\r\n\r\nd \n e')).toBe('a b c\n\nd\ne');
  });
});

describe('splitRecursively', () => {
  it('keeps every character when joined back together', () => {
    const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join(' ') + '\n\nTail paragraph.';
    const pieces = splitRecursively(text, 100);
    expect(pieces.join('')).toBe(text);
    expect(pieces.every((p) => p.length <= 100)).toBe(true);
  });

  it('hard-cuts text that has no separators', () => {
    const pieces = splitRecursively('x'.repeat(250), 100);
    expect(pieces.map((p) => p.length)).toEqual([100, 100, 50]);
  });
});

describe('packPieces', () => {
  it('respects chunk size and carries overlap forward', () => {
    const pieces = Array.from({ length: 10 }, (_, i) => `${sentence(i)} `);
    const chunks = packPieces(pieces, { chunkSize: 120, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(120);
    // The last sentence of each chunk opens the next one.
    for (let i = 1; i < chunks.length; i++) {
      const lastOfPrev = chunks[i - 1].split('. ').pop()!;
      expect(chunks[i].startsWith(lastOfPrev.replace(/\.$/, ''))).toBe(true);
    }
  });

  it('does not overlap when overlap is zero', () => {
    const pieces = Array.from({ length: 6 }, (_, i) => `${sentence(i)} `);
    const chunks = packPieces(pieces, { chunkSize: 100, overlap: 0 });
    expect(chunks.join(' ').match(/Sentence number/g)).toHaveLength(6);
  });
});

describe('chunkDocument', () => {
  it('keeps page numbers and never crosses pages', () => {
    const pages = [
      { page: 1, text: Array.from({ length: 30 }, (_, i) => sentence(i)).join(' ') },
      { page: 2, text: 'Short second page.' },
      { page: 3, text: '   ' },
    ];
    const chunks = chunkDocument('d1', 'doc.pdf', pages, { chunkSize: 300, overlap: 60 });
    expect(chunks.filter((c) => c.page === 1).length).toBeGreaterThan(1);
    expect(chunks.filter((c) => c.page === 2).map((c) => c.text)).toEqual(['Short second page.']);
    expect(chunks.some((c) => c.page === 3)).toBe(false);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
  });

  it('rejects invalid options', () => {
    expect(() => chunkDocument('d', 'n', [], { chunkSize: 10, overlap: 0 })).toThrow();
    expect(() => chunkDocument('d', 'n', [], { chunkSize: 200, overlap: 200 })).toThrow();
  });
});

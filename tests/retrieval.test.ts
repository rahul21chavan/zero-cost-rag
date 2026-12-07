import { describe, expect, it } from 'vitest';
import { Bm25Index, tokenize } from '../src/lib/bm25';
import type { Chunk } from '../src/lib/types';
import { cosine, VectorStore } from '../src/lib/vectorStore';

const chunk = (id: string, text: string, docId = 'd1'): Chunk => ({ id, docId, docName: `${docId}.txt`, page: null, index: 0, text });
const unit = (...v: number[]) => {
  const n = Math.hypot(...v);
  return Float32Array.from(v.map((x) => x / n));
};

describe('tokenize', () => {
  it('lowercases, strips accents and stopwords', () => {
    expect(tokenize('The Café is OPEN, and the menu-board says: 42!')).toEqual(['cafe', 'open', 'menu', 'board', 'says', '42']);
  });
});

describe('Bm25Index', () => {
  it('ranks documents with rare matching terms higher', () => {
    const idx = new Bm25Index();
    idx.add('the cat sat on the mat');
    idx.add('the dog chased the cat');
    idx.add('quarterly revenue grew in the cloud segment');
    const [a, b, c] = idx.scoreAll('dog cat');
    expect(b).toBeGreaterThan(a);
    expect(c).toBe(0);
  });
});

describe('cosine', () => {
  it('is 1 for identical unit vectors and throws on mismatch', () => {
    expect(cosine(unit(1, 2, 3), unit(1, 2, 3))).toBeCloseTo(1);
    expect(() => cosine([1, 2], [1, 2, 3])).toThrow();
  });
});

describe('VectorStore', () => {
  const store = new VectorStore();
  store.add(
    [chunk('a', 'invoice number INV-2048 was paid'), chunk('b', 'payment settled for the bill'), chunk('c', 'holiday schedule for the office', 'd2')],
    [unit(1, 0, 0), unit(0.9, 0.1, 0), unit(0, 0, 1)],
  );

  it('vector mode ranks by cosine similarity', () => {
    const res = store.search({ text: 'x', vector: unit(0.85, 0.15, 0) }, 3, 'vector');
    expect(res.map((r) => r.chunk.id)).toEqual(['b', 'a', 'c']);
    expect(res[0].keywordScore).toBeNull();
  });

  it('keyword mode returns only matching chunks', () => {
    const res = store.search({ text: 'INV-2048', vector: null }, 3, 'keyword');
    expect(res.map((r) => r.chunk.id)).toEqual(['a']);
  });

  it('hybrid mode lets an exact keyword match win a close vector race', () => {
    const res = store.search({ text: 'INV-2048', vector: unit(0.85, 0.15, 0) }, 2, 'hybrid');
    expect(res[0].chunk.id).toBe('a');
    expect(res[0].vectorScore).not.toBeNull();
    expect(res[0].keywordScore).toBeGreaterThan(0);
  });

  it('removes a document and keeps the rest searchable', () => {
    const s = new VectorStore();
    s.add([chunk('a', 'alpha'), chunk('c', 'gamma', 'd2')], [unit(1, 0), unit(0, 1)]);
    s.removeDocument('d1');
    expect(s.size).toBe(1);
    expect(s.search({ text: 'gamma', vector: null }, 5, 'keyword')[0].chunk.id).toBe('c');
  });
});

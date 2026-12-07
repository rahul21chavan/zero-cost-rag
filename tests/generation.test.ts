import { describe, expect, it } from 'vitest';
import { citedSources, parseCitations } from '../src/lib/citations';
import { extractiveAnswer, splitSentences } from '../src/lib/extractive';
import { buildMessages, buildUserPrompt, NOT_FOUND_ANSWER, sourceLabel } from '../src/lib/prompt';
import type { SearchResult } from '../src/lib/types';

const result = (text: string, page: number | null = 2): SearchResult => ({
  chunk: { id: text, docId: 'd', docName: 'guide.pdf', page, index: 0, text },
  score: 1,
  vectorScore: 1,
  keywordScore: 1,
});

describe('parseCitations', () => {
  it('splits text and citations, including grouped and adjacent ones', () => {
    expect(parseCitations('A [1]. B [2, 3][1].', 3)).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'cite', source: 1 },
      { type: 'text', text: '. B ' },
      { type: 'cite', source: 2 },
      { type: 'cite', source: 3 },
      { type: 'cite', source: 1 },
      { type: 'text', text: '.' },
    ]);
  });

  it('drops citations to sources that were never shown', () => {
    expect(citedSources('X [4] Y [2] Z [2]', 3)).toEqual([2]);
  });
});

describe('prompt', () => {
  it('numbers sources with their location', () => {
    const prompt = buildUserPrompt(' why? ', [result('first'), result('second', null)]);
    expect(prompt).toContain('[1] (guide.pdf, p. 2)\nfirst');
    expect(prompt).toContain('[2] (guide.pdf)\nsecond');
    expect(prompt.endsWith('Question: why?')).toBe(true);
    expect(sourceLabel(result('x', 7))).toBe('guide.pdf, p. 7');
  });

  it('keeps only recent history and puts sources on the last turn', () => {
    const history = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `t${i}` }) as const);
    const msgs = buildMessages([...history], 'q', [result('ctx')], 4);
    expect(msgs.map((m) => m.content.slice(0, 2))).toEqual(['t2', 't3', 't4', 't5', 'So']);
  });
});

describe('extractiveAnswer', () => {
  // Fake embedder: one dimension per keyword, so similarity is easy to reason about.
  const words = ['overlap', 'boundary', 'revenue'];
  const embed = async (texts: string[]) =>
    texts.map((t) => {
      const v = words.map((w) => (t.toLowerCase().includes(w) ? 1 : 0));
      const n = Math.hypot(...v) || 1;
      return Float32Array.from(v.map((x) => x / n));
    });

  it('quotes the closest sentences with citations, in document order', async () => {
    const [q] = await embed(['overlap boundary']);
    const answer = await extractiveAnswer(
      q,
      [
        result('Revenue grew a lot this year in all regions. Chunks overlap so a boundary sentence survives.'),
        result('Overlap is usually ten to twenty percent of the size.'),
      ],
      embed,
    );
    expect(answer).toBe('Chunks overlap so a boundary sentence survives. [1] Overlap is usually ten to twenty percent of the size. [2]');
  });

  it('admits when nothing is relevant', async () => {
    const [q] = await embed(['revenue']);
    expect(await extractiveAnswer(q, [result('Chunks overlap so a boundary sentence survives.')], embed)).toBe(NOT_FOUND_ANSWER);
  });

  it('drops markdown headings and list markers', () => {
    expect(splitSentences('## Stage 4: Retrieval\nVectors are stored in an index.\n- BM25 is strong on exact terms.')).toEqual([
      'Vectors are stored in an index.',
      'BM25 is strong on exact terms.',
    ]);
  });

  it('ignores fragments too short to carry a fact', () => {
    expect(splitSentences('Yes. This sentence is long enough to keep. No.')).toEqual(['This sentence is long enough to keep.']);
  });
});

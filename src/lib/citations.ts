export type AnswerSegment = { type: 'text'; text: string } | { type: 'cite'; source: number };

/** Matches [1], [1, 2] and [1,2,3]. Adjacent groups like [1][2] match separately. */
const CITATION = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/**
 * Splits an answer into plain text and citation markers. Citations that point
 * outside 1..sourceCount are dropped, so a model cannot cite a source that was
 * never shown to it.
 */
export function parseCitations(answer: string, sourceCount: number): AnswerSegment[] {
  const segments: AnswerSegment[] = [];
  let last = 0;
  for (const match of answer.matchAll(CITATION)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ type: 'text', text: answer.slice(last, start) });
    for (const n of match[1].split(',').map((s) => Number(s.trim()))) {
      if (Number.isInteger(n) && n >= 1 && n <= sourceCount) segments.push({ type: 'cite', source: n });
    }
    last = start + match[0].length;
  }
  if (last < answer.length) segments.push({ type: 'text', text: answer.slice(last) });
  return segments;
}

/** Distinct source numbers cited in an answer, in order of first use. */
export function citedSources(answer: string, sourceCount: number): number[] {
  const seen: number[] = [];
  for (const s of parseCitations(answer, sourceCount)) {
    if (s.type === 'cite' && !seen.includes(s.source)) seen.push(s.source);
  }
  return seen;
}

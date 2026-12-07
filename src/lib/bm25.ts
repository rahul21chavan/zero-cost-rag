const STOPWORDS = new Set(
  (
    'a an and are as at be but by for from has have he her his i if in into is it its me my no not of on or our ' +
    'she so than that the their them then there these they this to us was we were what when where which who why ' +
    'will with you your do does did can could would should how about'
  ).split(' '),
);

/** Lowercases, splits on anything that is not a letter or digit, and drops stopwords. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * A small Okapi BM25 index. Scores reward documents that contain rare query
 * terms, with diminishing returns for repeats (k1) and a length penalty (b).
 */
export class Bm25Index {
  private docs: Map<string, number>[] = [];
  private lengths: number[] = [];
  private docFreq = new Map<string, number>();
  private totalLength = 0;

  constructor(
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {}

  get size(): number {
    return this.docs.length;
  }

  /** Adds a document and returns its position in the index. */
  add(text: string): number {
    const tokens = tokenize(text);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) this.docFreq.set(t, (this.docFreq.get(t) ?? 0) + 1);
    this.docs.push(tf);
    this.lengths.push(tokens.length);
    this.totalLength += tokens.length;
    return this.docs.length - 1;
  }

  private idf(term: string): number {
    const n = this.docFreq.get(term) ?? 0;
    const N = this.docs.length;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  }

  /** Returns a BM25 score for every indexed document, in insertion order. */
  scoreAll(query: string): number[] {
    const terms = [...new Set(tokenize(query))];
    const avgLength = this.docs.length ? this.totalLength / this.docs.length : 0;
    return this.docs.map((tf, i) => {
      let score = 0;
      for (const term of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const norm = 1 - this.b + this.b * (avgLength ? this.lengths[i] / avgLength : 1);
        score += this.idf(term) * ((f * (this.k1 + 1)) / (f + this.k1 * norm));
      }
      return score;
    });
  }
}

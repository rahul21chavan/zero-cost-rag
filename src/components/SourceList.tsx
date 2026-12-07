import { citedSources } from '../lib/citations';
import { sourceLabel } from '../lib/prompt';
import type { SearchResult } from '../lib/types';

interface Props {
  sources: SearchResult[];
  answer: string;
  active: number | null;
  onSelect: (n: number | null) => void;
}

const fmt = (n: number | null, digits = 3) => (n === null ? '–' : n.toFixed(digits));

/** Retrieved chunks with their scores, so you can see why the answer says what it says. */
export function SourceList({ sources, answer, active, onSelect }: Props) {
  const cited = new Set(citedSources(answer, sources.length));
  return (
    <details className="sources" open={active !== null || undefined}>
      <summary>
        {sources.length} retrieved chunks · {cited.size} cited
      </summary>
      <ol>
        {sources.map((r, i) => {
          const n = i + 1;
          return (
            <li
              key={r.chunk.id}
              id={`src-${r.chunk.id}`}
              className={`source${active === n ? ' active' : ''}${cited.has(n) ? ' cited' : ''}`}
              onClick={() => onSelect(active === n ? null : n)}
            >
              <div className="source-head">
                <span className="cite static">{n}</span>
                <span className="source-label">{sourceLabel(r)}</span>
                <span className="scores" title="Fused rank score · cosine similarity · BM25">
                  score {fmt(r.score, 4)} · cos {fmt(r.vectorScore)} · bm25 {fmt(r.keywordScore, 2)}
                </span>
              </div>
              <p className={active === n ? '' : 'clamp'}>{r.chunk.text}</p>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

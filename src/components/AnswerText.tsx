import { Fragment } from 'react';
import { parseCitations } from '../lib/citations';

interface Props {
  text: string;
  sourceCount: number;
  active: number | null;
  onCite: (source: number) => void;
}

/** Renders an answer with [n] markers turned into clickable citation chips. */
export function AnswerText({ text, sourceCount, active, onCite }: Props) {
  return (
    <div className="answer">
      {parseCitations(text, sourceCount).map((seg, i) =>
        seg.type === 'text' ? (
          <Fragment key={i}>{seg.text}</Fragment>
        ) : (
          <button
            key={i}
            className={`cite${active === seg.source ? ' active' : ''}`}
            onClick={() => onCite(seg.source)}
            aria-label={`Show source ${seg.source}`}
          >
            {seg.source}
          </button>
        ),
      )}
    </div>
  );
}

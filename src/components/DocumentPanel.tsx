import { useRef, useState } from 'react';
import type { DocEntry } from '../hooks/useRag';
import type { ModelStatus } from '../lib/embedder';
import { ACCEPTED_EXTENSIONS } from '../lib/parsers';

interface Props {
  docs: DocEntry[];
  model: ModelStatus;
  onFiles: (files: File[]) => void;
  onSample: () => void;
  onRemove: (id: string) => void;
}

const STAGE_LABEL: Record<DocEntry['stage'], string> = {
  parsing: 'Parsing',
  chunking: 'Chunking',
  embedding: 'Embedding',
  ready: 'Indexed',
  error: 'Failed',
};

export function DocumentPanel({ docs, model, onFiles, onSample, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <section className="panel" aria-labelledby="docs-title">
      <h2 id="docs-title">
        <span className="step">1</span> Documents
      </h2>
      <div
        className={`dropzone${dragging ? ' dragging' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles([...e.dataTransfer.files]);
        }}
      >
        <strong>Drop files or click to upload</strong>
        <span className="muted">PDF, TXT, Markdown, CSV, JSON, HTML · up to 20 MB · never leaves your browser</span>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_EXTENSIONS.join(',')}
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      <button className="link" onClick={onSample}>
        No file handy? Load the sample RAG field guide
      </button>

      {model.state === 'loading' && (
        <div className="model-status">
          Downloading embedding model (about 23 MB, cached after the first visit)…
          <progress max={100} value={model.progress} />
        </div>
      )}
      {model.state === 'error' && <div className="error">The embedding model failed to load. Check your connection and reload.</div>}

      <ul className="doc-list">
        {docs.map((d) => (
          <li key={d.id} className={`doc ${d.stage}`}>
            <div className="doc-head">
              <span className="doc-name" title={d.name}>
                {d.name}
              </span>
              <button className="icon" aria-label={`Remove ${d.name}`} onClick={() => onRemove(d.id)}>
                ×
              </button>
            </div>
            <div className="doc-meta">
              <span className={`badge ${d.stage}`}>{STAGE_LABEL[d.stage]}</span>
              {d.pages > 0 && <span>{d.pages === 1 ? '1 page' : `${d.pages} pages`}</span>}
              {d.chunks > 0 && <span>{d.chunks} chunks</span>}
              {d.stage === 'embedding' && (
                <span>
                  {d.embedded}/{d.chunks}
                </span>
              )}
              {d.elapsedMs !== undefined && <span>{(d.elapsedMs / 1000).toFixed(1)} s</span>}
            </div>
            {d.stage === 'embedding' && <progress max={d.chunks || 1} value={d.embedded} />}
            {d.error && <div className="error">{d.error}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

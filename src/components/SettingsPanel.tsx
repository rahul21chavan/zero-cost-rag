import type { AnswerMode, Settings } from '../hooks/useRag';
import { PROVIDER_INFO } from '../lib/llm';
import type { RetrievalMode } from '../lib/types';

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onReindex: () => void;
  canReindex: boolean;
}

export function SettingsPanel({ settings, onChange, onReindex, canReindex }: Props) {
  const mode = settings.answerMode;
  const provider = mode === 'extractive' ? null : PROVIDER_INFO[mode];

  return (
    <section className="panel" aria-labelledby="settings-title">
      <h2 id="settings-title">
        <span className="step">2</span> Pipeline settings
      </h2>

      <fieldset>
        <legend>Answer generation</legend>
        <label className="radio">
          <input type="radio" checked={mode === 'extractive'} onChange={() => onChange({ answerMode: 'extractive' })} />
          <span>
            <strong>No key, extractive</strong>
            <small>Quotes the most relevant sentences. 100% in-browser.</small>
          </span>
        </label>
        {(['groq', 'gemini'] as const).map((p) => (
          <label className="radio" key={p}>
            <input type="radio" checked={mode === p} onChange={() => onChange({ answerMode: p as AnswerMode })} />
            <span>
              <strong>{PROVIDER_INFO[p].label} (free tier)</strong>
              <small>Writes a grounded answer with citations. Bring your own key.</small>
            </span>
          </label>
        ))}
      </fieldset>

      {provider && (
        <fieldset>
          <legend>{provider.label}</legend>
          <label>
            API key{' '}
            <a href={provider.keyUrl} target="_blank" rel="noreferrer">
              get a free key
            </a>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste your key"
              value={settings.keys[provider.id]}
              onChange={(e) => onChange({ keys: { ...settings.keys, [provider.id]: e.target.value.trim() } })}
            />
          </label>
          <label>
            Model
            <input
              list={`models-${provider.id}`}
              value={settings.models[provider.id]}
              onChange={(e) => onChange({ models: { ...settings.models, [provider.id]: e.target.value.trim() } })}
            />
            <datalist id={`models-${provider.id}`}>
              {provider.suggestedModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.rememberKeys} onChange={(e) => onChange({ rememberKeys: e.target.checked })} />
            Remember keys on this device
          </label>
          <p className="muted small">
            Your key is sent only with each request, through this app's stateless proxy, to {provider.label}. It is never
            stored on a server.
          </p>
        </fieldset>
      )}

      <fieldset>
        <legend>Retrieval</legend>
        <label>
          Search mode
          <select value={settings.retrieval} onChange={(e) => onChange({ retrieval: e.target.value as RetrievalMode })}>
            <option value="hybrid">Hybrid (vectors + BM25, fused with RRF)</option>
            <option value="vector">Vectors only (semantic)</option>
            <option value="keyword">BM25 only (keywords)</option>
          </select>
        </label>
        <label>
          Chunks per answer (top-k): {settings.topK}
          <input type="range" min={1} max={10} value={settings.topK} onChange={(e) => onChange({ topK: Number(e.target.value) })} />
        </label>
      </fieldset>

      <fieldset>
        <legend>Chunking</legend>
        <label>
          Chunk size: {settings.chunkSize} characters
          <input
            type="range"
            min={200}
            max={2000}
            step={50}
            value={settings.chunkSize}
            onChange={(e) => {
              const chunkSize = Number(e.target.value);
              onChange({ chunkSize, overlap: Math.min(settings.overlap, Math.floor(chunkSize / 2)) });
            }}
          />
        </label>
        <label>
          Overlap: {settings.overlap} characters
          <input
            type="range"
            min={0}
            max={Math.floor(settings.chunkSize / 2)}
            step={10}
            value={settings.overlap}
            onChange={(e) => onChange({ overlap: Number(e.target.value) })}
          />
        </label>
        <button className="secondary" disabled={!canReindex} onClick={onReindex}>
          Re-index documents with these settings
        </button>
      </fieldset>
    </section>
  );
}

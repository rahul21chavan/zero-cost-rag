import { ChatPanel } from './components/ChatPanel';
import { DocumentPanel } from './components/DocumentPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { useRag } from './hooks/useRag';

const PIPELINE = ['Upload', 'Parse', 'Chunk', 'Embed', 'Index', 'Retrieve', 'Answer + cite'];

export default function App() {
  const rag = useRag();

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Zero-Cost RAG</h1>
          <p className="tagline">
            End-to-end retrieval-augmented generation that runs in your browser. Free, private, with citations.
          </p>
        </div>
        <div className="stats">
          <span>
            <strong>{rag.stats.docs}</strong> docs
          </span>
          <span>
            <strong>{rag.stats.chunks}</strong> chunks
          </span>
          <a href="https://github.com/rahul21chavan/zero-cost-rag" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </div>
      </header>
      <ol className="pipeline" aria-label="Pipeline stages">
        {PIPELINE.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <main className="layout">
        <aside className="sidebar">
          <DocumentPanel
            docs={rag.docs}
            model={rag.model}
            onFiles={(f) => void rag.addFiles(f)}
            onSample={() => void rag.addSample()}
            onRemove={rag.removeDoc}
          />
          <SettingsPanel
            settings={rag.settings}
            onChange={rag.setSettings}
            onReindex={() => void rag.reindex()}
            canReindex={rag.docs.length > 0 && !rag.stats.indexing}
          />
        </aside>
        <ChatPanel
          messages={rag.messages}
          busy={rag.busy}
          ready={rag.stats.chunks > 0}
          onAsk={rag.ask}
          onStop={rag.stop}
          onClear={rag.clearChat}
        />
      </main>
    </div>
  );
}

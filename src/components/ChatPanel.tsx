import { useEffect, useRef, useState } from 'react';
import type { Message } from '../hooks/useRag';
import { PROVIDER_INFO } from '../lib/llm';
import { AnswerText } from './AnswerText';
import { SourceList } from './SourceList';

interface Props {
  messages: Message[];
  busy: boolean;
  ready: boolean;
  onAsk: (q: string) => Promise<void>;
  onStop: () => void;
  onClear: () => void;
}

const SUGGESTIONS = [
  'Why do chunks overlap?',
  'How does hybrid search combine BM25 and vectors?',
  'What should the model do when the answer is not in the sources?',
];

function modeLabel(m: Message): string {
  if (!m.mode || m.mode === 'extractive') return 'extractive, no LLM';
  return PROVIDER_INFO[m.mode].label;
}

function AssistantMessage({ m }: { m: Message }) {
  const [active, setActive] = useState<number | null>(null);
  const sources = m.sources ?? [];
  return (
    <div className="msg assistant">
      {m.pending && !m.content ? (
        <div className="typing">{sources.length ? 'Writing answer…' : 'Retrieving…'}</div>
      ) : (
        <AnswerText text={m.content} sourceCount={sources.length} active={active} onCite={(n) => setActive(n)} />
      )}
      {m.error && <div className="error">{m.error}</div>}
      {!m.pending && (
        <div className="msg-meta">
          {modeLabel(m)}
          {m.timings && ` · retrieval ${m.timings.retrievalMs.toFixed(0)} ms · answer ${(m.timings.answerMs / 1000).toFixed(1)} s`}
        </div>
      )}
      {sources.length > 0 && <SourceList sources={sources} answer={m.content} active={active} onSelect={setActive} />}
    </div>
  );
}

export function ChatPanel({ messages, busy, ready, onAsk, onStop, onClear }: Props) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and
    // React would treat a returned value as the effect's cleanup function.
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const submit = async (q: string) => {
    setError(null);
    try {
      setInput('');
      await onAsk(q);
    } catch (err) {
      setInput(q);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="chat" aria-labelledby="chat-title">
      <header className="chat-head">
        <h2 id="chat-title">
          <span className="step">3</span> Ask your documents
        </h2>
        {messages.length > 0 && (
          <button className="link" onClick={onClear}>
            Clear chat
          </button>
        )}
      </header>

      <div className="messages">
        {messages.length === 0 && (
          <div className="empty">
            {ready ? (
              <>
                <p>Ask anything about your documents. Every answer cites the chunks it used.</p>
                <div className="suggestions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} className="chip" onClick={() => submit(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p>Upload a document (or load the sample) to start. Suggestions here fit the sample guide.</p>
            )}
          </div>
        )}
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="msg user">
              {m.content}
            </div>
          ) : (
            <AssistantMessage key={m.id} m={m} />
          ),
        )}
        <div ref={end} />
      </div>

      {error && <div className="error">{error}</div>}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={ready ? 'Ask a question…' : 'Index a document first'}
          disabled={!ready}
          aria-label="Question"
        />
        {busy ? (
          <button type="button" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!ready || !input.trim()}>
            Ask
          </button>
        )}
      </form>
    </section>
  );
}

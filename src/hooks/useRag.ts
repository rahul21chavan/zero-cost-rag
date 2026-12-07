import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chunkDocument } from '../lib/chunker';
import { Embedder, type ModelStatus } from '../lib/embedder';
import { extractiveAnswer } from '../lib/extractive';
import { PROVIDER_INFO, streamChat, type Provider } from '../lib/llm';
import { parseFile } from '../lib/parsers';
import { buildMessages, SYSTEM_PROMPT } from '../lib/prompt';
import type { ChatTurn, RetrievalMode, SearchResult } from '../lib/types';
import { VectorStore } from '../lib/vectorStore';

export type AnswerMode = 'extractive' | Provider;

export interface Settings {
  chunkSize: number;
  overlap: number;
  topK: number;
  retrieval: RetrievalMode;
  answerMode: AnswerMode;
  models: Record<Provider, string>;
  keys: Record<Provider, string>;
  rememberKeys: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  chunkSize: 800,
  overlap: 150,
  topK: 5,
  retrieval: 'hybrid',
  answerMode: 'extractive',
  models: { groq: PROVIDER_INFO.groq.defaultModel, gemini: PROVIDER_INFO.gemini.defaultModel },
  keys: { groq: '', gemini: '' },
  rememberKeys: false,
};

export type DocStage = 'parsing' | 'chunking' | 'embedding' | 'ready' | 'error';

export interface DocEntry {
  id: string;
  name: string;
  stage: DocStage;
  pages: number;
  chunks: number;
  characters: number;
  embedded: number;
  error?: string;
  /** Milliseconds spent from upload to indexed. */
  elapsedMs?: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Retrieved chunks shown to the model, in source-number order. */
  sources?: SearchResult[];
  mode?: AnswerMode;
  pending?: boolean;
  error?: string;
  timings?: { retrievalMs: number; answerMs: number };
}

const SETTINGS_KEY = 'zero-cost-rag:settings';
const KEYS_KEY = 'zero-cost-rag:keys';

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    const keys = JSON.parse(localStorage.getItem(KEYS_KEY) ?? sessionStorage.getItem(KEYS_KEY) ?? '{}');
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      models: { ...DEFAULT_SETTINGS.models, ...saved.models },
      keys: { ...DEFAULT_SETTINGS.keys, ...keys },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: Settings): void {
  const { keys, ...rest } = s;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));
  // Keys stay in this tab only, unless the user opts in to remembering them on this device.
  if (s.rememberKeys) {
    localStorage.setItem(KEYS_KEY, JSON.stringify(keys));
    sessionStorage.removeItem(KEYS_KEY);
  } else {
    sessionStorage.setItem(KEYS_KEY, JSON.stringify(keys));
    localStorage.removeItem(KEYS_KEY);
  }
}

const uid = () => Math.random().toString(36).slice(2, 10);

export function useRag() {
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [model, setModel] = useState<ModelStatus>({ state: 'idle', progress: 0 });
  const [busy, setBusy] = useState(false);

  const store = useRef(new VectorStore());
  const embedder = useRef<Embedder | null>(null);
  const files = useRef(new Map<string, File>());
  const abort = useRef<AbortController | null>(null);

  const getEmbedder = useCallback(() => {
    embedder.current ??= new Embedder(setModel);
    return embedder.current;
  }, []);

  useEffect(() => () => embedder.current?.dispose(), []);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const updateDoc = (id: string, patch: Partial<DocEntry>) =>
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  const ingest = useCallback(
    async (file: File, docId: string, chunkSize: number, overlap: number) => {
      const started = performance.now();
      try {
        updateDoc(docId, { stage: 'parsing', error: undefined, embedded: 0 });
        const parsed = await parseFile(file);
        updateDoc(docId, {
          stage: 'chunking',
          pages: parsed.pages.length,
          characters: parsed.pages.reduce((n, p) => n + p.text.length, 0),
        });
        const chunks = chunkDocument(docId, parsed.name, parsed.pages, { chunkSize, overlap });
        updateDoc(docId, { stage: 'embedding', chunks: chunks.length });
        const vectors = await getEmbedder().embed(
          chunks.map((c) => c.text),
          (done) => updateDoc(docId, { embedded: done }),
        );
        store.current.removeDocument(docId);
        store.current.add(chunks, vectors);
        updateDoc(docId, { stage: 'ready', embedded: chunks.length, elapsedMs: performance.now() - started });
      } catch (err) {
        updateDoc(docId, { stage: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    },
    [getEmbedder],
  );

  const addFiles = useCallback(
    async (list: File[]) => {
      const entries = list.map((file) => {
        const id = uid();
        files.current.set(id, file);
        return { id, file };
      });
      setDocs((prev) => [
        ...prev,
        ...entries.map(({ id, file }) => ({
          id,
          name: file.name,
          stage: 'parsing' as const,
          pages: 0,
          chunks: 0,
          characters: 0,
          embedded: 0,
        })),
      ]);
      // One at a time: the embedding worker is a single queue anyway.
      for (const { id, file } of entries) await ingest(file, id, settings.chunkSize, settings.overlap);
    },
    [ingest, settings.chunkSize, settings.overlap],
  );

  const addSample = useCallback(async () => {
    const res = await fetch('/samples/rag-field-guide.md');
    const text = await res.text();
    await addFiles([new File([text], 'rag-field-guide.md', { type: 'text/markdown' })]);
  }, [addFiles]);

  const removeDoc = useCallback((id: string) => {
    store.current.removeDocument(id);
    files.current.delete(id);
    setDocs((prev) => prev.filter((d) => d.id !== id));
  }, []);

  /** Re-chunks and re-embeds every document, e.g. after changing chunk size. */
  const reindex = useCallback(async () => {
    store.current.clear();
    for (const [id, file] of files.current) await ingest(file, id, settings.chunkSize, settings.overlap);
  }, [ingest, settings.chunkSize, settings.overlap]);

  const patchMessage = (id: string, patch: Partial<Message> | ((m: Message) => Partial<Message>)) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)));

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || busy) return;
      const mode = settings.answerMode;
      if (mode !== 'extractive' && !settings.keys[mode]) {
        throw new Error(`Add your free ${PROVIDER_INFO[mode].label} API key in Settings, or switch to the no-key mode.`);
      }
      const history: ChatTurn[] = messages
        .filter((m) => !m.pending && !m.error)
        .map((m) => ({ role: m.role, content: m.content }));

      const userMsg: Message = { id: uid(), role: 'user', content: q };
      const botId = uid();
      setMessages((prev) => [...prev, userMsg, { id: botId, role: 'assistant', content: '', pending: true, mode }]);
      setBusy(true);
      const controller = new AbortController();
      abort.current = controller;

      try {
        const t0 = performance.now();
        const needVector = settings.retrieval !== 'keyword' || mode === 'extractive';
        const vector = needVector ? await getEmbedder().embedOne(q) : null;
        const sources = store.current.search({ text: q, vector }, settings.topK, settings.retrieval);
        const retrievalMs = performance.now() - t0;
        patchMessage(botId, { sources });

        let answer: string;
        if (sources.length === 0) {
          answer = "I couldn't find anything relevant in the uploaded documents.";
        } else if (mode === 'extractive') {
          answer = await extractiveAnswer(vector!, sources, (texts) => getEmbedder().embed(texts));
        } else {
          answer = await streamChat({
            provider: mode,
            model: settings.models[mode],
            apiKey: settings.keys[mode],
            system: SYSTEM_PROMPT,
            messages: buildMessages(history, q, sources),
            signal: controller.signal,
            onToken: (t) => patchMessage(botId, (m) => ({ content: m.content + t })),
          });
        }
        patchMessage(botId, {
          content: answer,
          pending: false,
          timings: { retrievalMs, answerMs: performance.now() - t0 - retrievalMs },
        });
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        patchMessage(botId, (m) => ({
          pending: false,
          error: aborted ? undefined : err instanceof Error ? err.message : String(err),
          content: aborted ? m.content + (m.content ? ' …' : 'Stopped.') : m.content,
        }));
      } finally {
        setBusy(false);
        abort.current = null;
      }
    },
    [busy, getEmbedder, messages, settings],
  );

  const stop = useCallback(() => abort.current?.abort(), []);
  const clearChat = useCallback(() => setMessages([]), []);

  const stats = useMemo(
    () => ({
      docs: docs.filter((d) => d.stage === 'ready').length,
      chunks: docs.reduce((n, d) => n + (d.stage === 'ready' ? d.chunks : 0), 0),
      indexing: docs.some((d) => d.stage !== 'ready' && d.stage !== 'error'),
    }),
    [docs],
  );

  return {
    settings,
    setSettings,
    docs,
    messages,
    model,
    busy,
    stats,
    addFiles,
    addSample,
    removeDoc,
    reindex,
    ask,
    stop,
    clearChat,
    warmup: () => getEmbedder().warmup(),
  };
}

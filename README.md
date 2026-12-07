# Zero-Cost RAG

**An end-to-end retrieval-augmented generation (RAG) proof of concept that costs nothing to run.** Upload documents, and the app parses, chunks, embeds and indexes them in your browser, retrieves the most relevant passages with hybrid search, and answers with citations you can click to check.

[![Live demo](https://img.shields.io/badge/demo-live-brightgreen)](https://zero-cost-rag.vercel.app)
[![CI](https://github.com/rahul21chavan/zero-cost-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/rahul21chavan/zero-cost-rag/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Live demo: [zero-cost-rag.vercel.app](https://zero-cost-rag.vercel.app)** (no sign-up, no key needed: click "Load the sample RAG field guide" and ask a question)

## Why this project

Most RAG demos need a paid embedding API, a hosted vector database and an LLM key before you can ask a single question. This one shows the full pipeline with **no paid services and no server-side state**:

| Stage | How it works here | Cost |
|---|---|---|
| Upload and parse | PDF (page by page, via pdf.js), TXT, Markdown, CSV, JSON and HTML, parsed in the browser | Free, files never leave the device |
| Chunking | Recursive splitter that prefers paragraph, line, then sentence boundaries, with configurable size and overlap. Chunks never cross pages, so citations carry exact page numbers | Free |
| Embeddings | `all-MiniLM-L6-v2` (384 dims) running in a Web Worker through Transformers.js and ONNX Runtime WebAssembly | Free, cached after the first load |
| Vector store | In-memory index with cosine similarity, plus a BM25 keyword index | Free |
| Retrieval | Hybrid search: dense vectors and BM25 fused with Reciprocal Rank Fusion. Vector-only and keyword-only modes for comparison | Free |
| Answer | **No-key mode:** extractive answers that quote the closest sentences, each cited. **LLM mode:** grounded answers from Groq or Google Gemini free tiers, using your own key | Free |
| Citations | `[n]` markers become clickable chips that open the exact chunk, with its file, page and retrieval scores | Free |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    A[Upload files] --> B[Parse<br/>pdf.js / text / HTML]
    B --> C[Chunk<br/>recursive splitter + overlap]
    C --> D[Embed<br/>MiniLM in a Web Worker]
    D --> E[(In-memory index<br/>vectors + BM25)]
    Q[Question] --> QE[Embed question]
    QE --> R[Hybrid retrieval<br/>RRF fusion, top-k]
    E --> R
    R --> X[Extractive answer<br/>no key needed]
    R --> P[Grounded prompt<br/>numbered sources]
    X --> UI[Answer with<br/>clickable citations]
  end
  P -->|your key, per request| F[/api/chat<br/>Vercel Edge Function/]
  F -->|stream| G[Groq or Gemini<br/>free tier]
  G --> F --> UI
```

The only server code is a stateless [Edge Function](api/chat.ts) that forwards one request to the provider you picked and turns its stream into plain text. It stores nothing and logs nothing. Your key is sent in a header with each request and is kept in your browser's session storage (or local storage, if you tick "Remember keys").

## Quick start

```bash
git clone https://github.com/rahul21chavan/zero-cost-rag.git
cd zero-cost-rag
npm install
npm run dev        # http://localhost:5173
```

Click **Load the sample RAG field guide** to try it with no file of your own. The first run downloads the embedding model (about 23 MB) from the Hugging Face Hub, and the browser caches it after that.

For LLM answers, get a free key from [Groq](https://console.groq.com/keys) or [Google AI Studio](https://aistudio.google.com/apikey), choose that provider under **Pipeline settings**, and paste the key. No environment variables are needed.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server, with `/api/chat` served by the same handler used in production |
| `npm test` | Unit tests (Vitest) for chunking, BM25, vector search, fusion, prompting, citations, extractive answers and the proxy |
| `npm run build` | Type-check and production build into `dist/` |

## Deploy your own on Vercel (free Hobby plan)

1. Fork this repo.
2. In Vercel, choose **Add New → Project** and import the fork. The framework preset (Vite) and settings come from [`vercel.json`](vercel.json).
3. Click **Deploy**. There are no environment variables or secrets to set.

Or from the command line: `npx vercel --prod`.

## How the pieces work

**Chunking** ([`src/lib/chunker.ts`](src/lib/chunker.ts)). Text is split on the most meaningful separator that keeps pieces under the chunk size (paragraphs, then lines, then sentences, then words), and the pieces are packed greedily into chunks. Each new chunk starts with the last whole pieces of the previous one, up to the overlap size, so facts that sit on a boundary are still retrievable with context.

**Hybrid retrieval** ([`src/lib/vectorStore.ts`](src/lib/vectorStore.ts), [`src/lib/bm25.ts`](src/lib/bm25.ts)). Dense vectors catch paraphrases. BM25 catches exact terms such as IDs, names and acronyms that small embedding models miss. Reciprocal Rank Fusion merges the two ranked lists using ranks only, so the scores do not need calibrating against each other.

**Grounded generation** ([`src/lib/prompt.ts`](src/lib/prompt.ts)). Retrieved chunks are numbered and passed as sources. The system prompt tells the model to use only those sources, cite every claim as `[n]`, and say so when the answer is not there. Citations that point to a source number that was not shown are dropped when rendering ([`src/lib/citations.ts`](src/lib/citations.ts)).

**Extractive fallback** ([`src/lib/extractive.ts`](src/lib/extractive.ts)). Without a key, each sentence of the retrieved chunks is embedded and the ones closest to the question are quoted in document order with their citations. It cannot hallucinate, and it also cannot synthesise across sources, which is a useful contrast with LLM mode.

**Retrieval inspector.** Under every answer you can open the retrieved chunks and see the fused score, cosine similarity and BM25 score for each, which makes it easy to compare chunk sizes, top-k values and search modes.

## Project layout

```
api/chat.ts                 Vercel Edge Function entry (stateless LLM proxy)
src/server/chatProxy.ts     Provider adapters, validation and SSE-to-text streaming
src/workers/                Embedding model in a Web Worker
src/lib/                    Parsing, chunking, BM25, vector store, prompts, citations
src/hooks/useRag.ts         Pipeline orchestration and app state
src/components/             Document, settings and chat panels
public/samples/             Sample document for a zero-setup demo
tests/                      Vitest unit tests
```

## Limits of this proof of concept

- The index lives in memory, so reloading the page clears it. Persisting vectors in IndexedDB is a natural next step.
- Scanned PDFs need OCR first; only PDFs with a text layer are supported.
- MiniLM is small and English-focused. It is fast in the browser but less accurate than large hosted embedding models.
- Free LLM tiers have rate limits that change over time, and model ids get retired. The model field in Settings is editable for that reason.
- Very large document sets (tens of thousands of chunks) would need an approximate nearest-neighbour index instead of a linear scan.

## Tech stack

React 19, TypeScript, Vite, Transformers.js (ONNX Runtime Web), pdf.js, Vitest, Vercel Edge Functions.

## License

[MIT](LICENSE) © 2026 Rahul Chavan

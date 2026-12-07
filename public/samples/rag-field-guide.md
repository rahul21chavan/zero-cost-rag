# A Field Guide to Retrieval-Augmented Generation

This guide explains the moving parts of a retrieval-augmented generation (RAG) system. It is the sample document bundled with Zero-Cost RAG, so every question you ask about it can be checked against the text.

## What problem RAG solves

A language model only knows what was in its training data. It cannot see your contracts, handbooks or research notes, and it may invent an answer when it does not know one. Retrieval-augmented generation fixes this by looking up the relevant passages first and giving them to the model as context. The model is then asked to answer only from those passages and to cite them, which makes every claim traceable to a source.

## Stage 1: Parsing

Parsing turns files into plain text. PDFs are read page by page so that each passage keeps its page number. HTML pages lose their scripts and styles, and Markdown is kept as written. Scanned PDFs contain images rather than text, so they need optical character recognition (OCR) before they can be indexed.

## Stage 2: Chunking

Whole documents are too long to compare against a short question, so they are split into chunks of a few hundred words. A good splitter prefers natural boundaries: it first tries paragraph breaks, then line breaks, then sentence endings, and only cuts inside a sentence as a last resort.

Chunks overlap slightly. When a sentence that matters falls on the boundary between two chunks, the overlap means both chunks still contain it with enough surrounding context to be understood. Typical settings are 500 to 1,000 characters per chunk with 10 to 20 percent overlap.

Chunk size is a trade-off. Small chunks are precise but can lose context; large chunks keep context but dilute the signal, so retrieval becomes less accurate. Chunks should not cross page boundaries if you want exact page citations.

## Stage 3: Embeddings

An embedding model maps a piece of text to a vector, a list of numbers, so that texts with similar meaning end up close together. Zero-Cost RAG uses all-MiniLM-L6-v2, a small sentence-transformer model that produces 384-dimensional vectors and runs directly in the browser through WebAssembly. Vectors are normalised to unit length, so the dot product of two vectors equals their cosine similarity.

Because the model runs locally, documents are never uploaded anywhere to be embedded, and there is no cost per call.

## Stage 4: Indexing and retrieval

The vectors are stored in an index. When a question arrives, it is embedded with the same model, and the chunks whose vectors are most similar to the question vector are returned. This is called dense or semantic retrieval, and it finds passages that mean the same thing even when they use different words.

Dense retrieval can miss exact terms such as product codes, names or rare acronyms. Keyword search with BM25 is strong exactly there. BM25 scores a chunk higher when it contains rare query terms, gives diminishing credit for repeated terms, and penalises very long chunks.

Hybrid search runs both methods and merges the two ranked lists with Reciprocal Rank Fusion (RRF). Each chunk receives 1 / (60 + rank) from every list it appears in, and the sums decide the final order. RRF only uses ranks, so it does not need the two scores to be on the same scale.

The number of chunks passed to the model is called top-k. A small k keeps the prompt focused; a larger k improves recall for broad questions but adds noise and cost.

## Stage 5: Grounded generation

The retrieved chunks are numbered and placed in the prompt as sources. The model is instructed to use only those sources, to cite each claim with the source number in square brackets, and to say plainly when the sources do not contain the answer. Refusing in that case is the correct behaviour: a confident answer without support is worse than no answer.

When no language model is available, an extractive answer is still possible. The system embeds each sentence of the retrieved chunks and quotes the sentences closest to the question, each with its citation. Extractive answers cannot hallucinate, but they cannot combine facts or rephrase either.

## Stage 6: Evaluation

A RAG system should be measured, not just demoed. Useful checks include retrieval recall (did the right chunk appear in the top-k?), faithfulness (is every sentence supported by a cited source?), and answer relevance (does the answer address the question?). A small hand-written set of questions with known answers is enough to compare chunk sizes, top-k values and search modes.

## Common failure modes

- The answer is in the document but not retrieved: try hybrid search, smaller chunks or a larger top-k.
- The answer is retrieved but ignored: the prompt may be too long, or the relevant chunk may be buried among noisy ones.
- The model cites the wrong source: lower the temperature and keep chunks short enough that each covers one idea.
- Tables and charts read poorly: they often need special handling, such as converting tables to Markdown before chunking.

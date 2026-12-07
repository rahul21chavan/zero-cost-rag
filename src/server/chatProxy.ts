/**
 * Stateless proxy from the browser to a free-tier LLM provider.
 *
 * The user's API key arrives in the `x-llm-key` header, is forwarded to the
 * provider for this one request, and is never stored or logged. The response
 * is normalised to a plain-text stream so the client does not need to know
 * each provider's streaming format.
 *
 * Uses only Web-standard APIs (Request, Response, fetch, streams), so the same
 * code runs as a Vercel Edge Function and inside the Vite dev server.
 */

export const PROVIDERS = ['groq', 'gemini'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface ProxyMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProxyRequestBody {
  provider: Provider;
  model: string;
  system: string;
  messages: ProxyMessage[];
  temperature?: number;
}

/** Upper bound on prompt size, to keep a stray request from burning the user's quota. */
export const MAX_PROMPT_CHARS = 60_000;
const MODEL_ID = /^[\w.:/-]{1,100}$/;

export class ProxyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function validateBody(raw: unknown): ProxyRequestBody {
  if (typeof raw !== 'object' || raw === null) throw new ProxyError(400, 'Body must be a JSON object.');
  const body = raw as Record<string, unknown>;
  if (!PROVIDERS.includes(body.provider as Provider)) {
    throw new ProxyError(400, `provider must be one of: ${PROVIDERS.join(', ')}.`);
  }
  if (typeof body.model !== 'string' || !MODEL_ID.test(body.model)) throw new ProxyError(400, 'Invalid model id.');
  if (typeof body.system !== 'string') throw new ProxyError(400, 'system must be a string.');
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new ProxyError(400, 'messages must be a non-empty array.');
  }
  let total = body.system.length;
  for (const m of body.messages) {
    if (typeof m !== 'object' || m === null) throw new ProxyError(400, 'Invalid message.');
    const { role, content } = m as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
      throw new ProxyError(400, 'Each message needs role "user" or "assistant" and string content.');
    }
    total += content.length;
  }
  if (total > MAX_PROMPT_CHARS) throw new ProxyError(413, `Prompt is larger than ${MAX_PROMPT_CHARS} characters.`);
  const temperature = typeof body.temperature === 'number' ? Math.min(Math.max(body.temperature, 0), 1) : 0.2;
  return {
    provider: body.provider as Provider,
    model: body.model,
    system: body.system,
    messages: body.messages as ProxyMessage[],
    temperature,
  };
}

interface UpstreamCall {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  /** Pulls the text delta out of one SSE `data:` payload. */
  extract: (data: unknown) => string;
}

export function buildUpstream(req: ProxyRequestBody, apiKey: string): UpstreamCall {
  if (req.provider === 'groq') {
    return {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: {
        model: req.model,
        stream: true,
        temperature: req.temperature,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
      },
      extract: (data) => {
        const d = data as { choices?: { delta?: { content?: string } }[] };
        return d.choices?.[0]?.delta?.content ?? '';
      },
    };
  }
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`,
    headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
    body: {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { temperature: req.temperature },
    },
    extract: (data) => {
      const d = data as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return (d.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    },
  };
}

/** Converts a Server-Sent Events byte stream into a stream of text deltas. */
export function sseToText(body: ReadableStream<Uint8Array>, extract: (data: unknown) => string): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';

  const handleLine = (line: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const text = extract(JSON.parse(payload));
      if (text) controller.enqueue(encoder.encode(text));
    } catch {
      // Ignore keep-alive or malformed lines rather than failing the whole answer.
    }
  };

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(bytes, controller) {
        buffer += decoder.decode(bytes, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) handleLine(line, controller);
      },
      flush(controller) {
        buffer += decoder.decode();
        if (buffer) handleLine(buffer, controller);
      },
    }),
  );
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/** Pulls a readable message out of a provider error body without echoing anything sensitive. */
async function upstreamMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string } | { error?: unknown }[];
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    const err = (first as { error?: { message?: string } | string }).error;
    const message = typeof err === 'string' ? err : err?.message;
    if (message) return message.slice(0, 300);
  } catch {
    // Not JSON.
  }
  return `Provider returned HTTP ${res.status}.`;
}

export async function handleChat(request: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return jsonError(405, 'Use POST.');
  const apiKey = request.headers.get('x-llm-key')?.trim();
  if (!apiKey) return jsonError(401, 'Missing API key. Add your free Groq or Gemini key in Settings.');

  let body: ProxyRequestBody;
  try {
    body = validateBody(await request.json());
  } catch (err) {
    if (err instanceof ProxyError) return jsonError(err.status, err.message);
    return jsonError(400, 'Body must be valid JSON.');
  }

  const upstream = buildUpstream(body, apiKey);
  let res: Response;
  try {
    res = await fetchImpl(upstream.url, {
      method: 'POST',
      headers: upstream.headers,
      body: JSON.stringify(upstream.body),
      signal: request.signal,
    });
  } catch {
    return jsonError(502, `Could not reach ${body.provider}.`);
  }
  if (!res.ok || !res.body) {
    const status = res.status === 401 || res.status === 403 ? 401 : res.status === 429 ? 429 : 502;
    return jsonError(status, `${body.provider}: ${await upstreamMessage(res)}`);
  }

  return new Response(sseToText(res.body, upstream.extract), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

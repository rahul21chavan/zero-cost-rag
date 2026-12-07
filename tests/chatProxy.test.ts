import { describe, expect, it, vi } from 'vitest';
import { buildUpstream, handleChat, MAX_PROMPT_CHARS, validateBody } from '../src/server/chatProxy';

const sse = (lines: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      // Split across arbitrary byte boundaries to exercise buffering.
      const all = new TextEncoder().encode(lines.map((l) => `${l}\n\n`).join(''));
      for (let i = 0; i < all.length; i += 7) c.enqueue(all.slice(i, i + 7));
      c.close();
    },
  });

const body = { provider: 'groq', model: 'llama-3.3-70b-versatile', system: 'sys', messages: [{ role: 'user', content: 'hi' }] };
const req = (b: unknown, key: string | null = 'k-123', method = 'POST') =>
  new Request('http://x/api/chat', {
    method,
    headers: key ? { 'x-llm-key': key, 'content-type': 'application/json' } : {},
    body: method === 'POST' ? JSON.stringify(b) : undefined,
  });

describe('validateBody', () => {
  it('accepts a valid body and clamps temperature', () => {
    expect(validateBody({ ...body, temperature: 5 }).temperature).toBe(1);
  });
  it.each([
    [{ ...body, provider: 'openai' }, 400],
    [{ ...body, model: 'bad model id!' }, 400],
    [{ ...body, messages: [] }, 400],
    [{ ...body, messages: [{ role: 'system', content: 'x' }] }, 400],
    [{ ...body, system: 'x'.repeat(MAX_PROMPT_CHARS + 1) }, 413],
  ])('rejects %#', (b, status) => {
    expect(() => validateBody(b)).toThrow(expect.objectContaining({ status }));
  });
});

describe('buildUpstream', () => {
  it('maps assistant to model role and sends the key in a header for Gemini', () => {
    const up = buildUpstream(
      { provider: 'gemini', model: 'gemini-x', system: 's', messages: [{ role: 'assistant', content: 'a' }], temperature: 0 },
      'gk',
    );
    expect(up.url).toContain('/models/gemini-x:streamGenerateContent?alt=sse');
    expect(up.url).not.toContain('gk');
    expect(up.headers['x-goog-api-key']).toBe('gk');
    expect((up.body as { contents: { role: string }[] }).contents[0].role).toBe('model');
  });
});

describe('handleChat', () => {
  it('requires POST and a key', async () => {
    expect((await handleChat(req(body, 'k', 'GET'))).status).toBe(405);
    expect((await handleChat(req(body, null))).status).toBe(401);
  });

  it('streams Groq deltas as plain text', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        sse([
          'data: {"choices":[{"delta":{"content":"Hello"}}]}',
          ': keep-alive',
          'data: {"choices":[{"delta":{"content":" world [1]"}}]}',
          'data: [DONE]',
        ]),
      ),
    );
    const res = await handleChat(req(body), fetchMock as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Hello world [1]');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer k-123');
  });

  it('streams Gemini parts as plain text', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(sse(['data: {"candidates":[{"content":{"parts":[{"text":"Grounded "},{"text":"answer"}]}}]}'])),
    );
    const res = await handleChat(req({ ...body, provider: 'gemini', model: 'gemini-x' }), fetchMock as unknown as typeof fetch);
    expect(await res.text()).toBe('Grounded answer');
  });

  it('passes on a readable provider error without the key', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401 }));
    const res = await handleChat(req(body), fetchMock as unknown as typeof fetch);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('groq: Invalid API Key');
    expect(json.error).not.toContain('k-123');
  });
});

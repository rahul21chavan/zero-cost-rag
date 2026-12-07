import type { Provider } from '../server/chatProxy';
import type { ChatTurn } from './types';

export type { Provider };

export interface ProviderInfo {
  id: Provider;
  label: string;
  defaultModel: string;
  suggestedModels: string[];
  keyUrl: string;
}

/** Free-tier providers. Model ids change over time, so the model field stays editable in Settings. */
export const PROVIDER_INFO: Record<Provider, ProviderInfo> = {
  groq: {
    id: 'groq',
    label: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    keyUrl: 'https://console.groq.com/keys',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-3.6-flash'],
    keyUrl: 'https://aistudio.google.com/apikey',
  },
};

export interface StreamChatArgs {
  provider: Provider;
  model: string;
  apiKey: string;
  system: string;
  messages: ChatTurn[];
  signal?: AbortSignal;
  onToken: (text: string) => void;
}

/** Calls the /api/chat proxy and streams the answer text. Resolves with the full answer. */
export async function streamChat({ provider, model, apiKey, system, messages, signal, onToken }: StreamChatArgs): Promise<string> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-llm-key': apiKey },
    body: JSON.stringify({ provider, model, system, messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.json().catch(() => null);
    throw new Error((detail as { error?: string } | null)?.error ?? `Request failed with HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    full += text;
    onToken(text);
  }
  return full;
}

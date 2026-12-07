import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { defineConfig, type Plugin } from 'vite';
import { handleChat } from './src/server/chatProxy.ts';

/**
 * Serves /api/chat during `npm run dev` with the same handler that runs as a
 * Vercel Edge Function in production, so local and deployed behaviour match.
 */
function devApi(): Plugin {
  return {
    name: 'dev-api-chat',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req: IncomingMessage, res: ServerResponse) => {
        const controller = new AbortController();
        res.on('close', () => controller.abort());
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const request = new Request(`http://localhost${req.url ?? ''}`, {
          method: req.method,
          headers,
          body: req.method === 'POST' ? (Readable.toWeb(req) as ReadableStream) : undefined,
          signal: controller.signal,
          // Required by Node's fetch when the body is a stream.
          duplex: 'half',
        } as RequestInit);
        const response = await handleChat(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        if (!response.body) return res.end();
        try {
          for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
        } catch {
          // Client went away.
        }
        res.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});

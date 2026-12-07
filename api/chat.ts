import { handleChat } from '../src/server/chatProxy';

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleChat(request);
}

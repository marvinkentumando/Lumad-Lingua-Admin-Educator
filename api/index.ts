import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server.ts';

const app = createApiApp();

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
): void {
  const rawUrl = req.url || '/api';
  const qIdx = rawUrl.indexOf('?');
  const basePath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const search = qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '';
  const params = new URLSearchParams(search);
  const rewrittenSubpath = params.get('__vercel_path');

  if (rewrittenSubpath !== null) {
    params.delete('__vercel_path');
    const cleanSubpath = rewrittenSubpath.replace(/^\/+/, '');
    const remainingQuery = params.toString();
    req.url = `/api/${cleanSubpath}${remainingQuery ? `?${remainingQuery}` : ''}`;
  } else if (!basePath.startsWith('/api')) {
    req.url = `/api${basePath.startsWith('/') ? basePath : `/${basePath}`}${search ? `?${search}` : ''}`;
  }

  app(req as unknown as Parameters<typeof app>[0], res as unknown as Parameters<typeof app>[1]);
}

import { handleApiRequest } from '../server.js';

export function createApiHandler() {
  return async function handler(request, response) {
    const host = request.headers?.['x-forwarded-host']
      || request.headers?.host
      || 'localhost';

    try {
      const url = new URL(request.url || '/', `https://${host}`);
      await handleApiRequest(request, response, url);
    } catch (error) {
      const status = error?.status || (error?.code === 'ENOENT' ? 404 : 500);
      if (response.destroyed || response.writableEnded) {
        return;
      }

      response.writeHead(status, {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
      });
      response.end(JSON.stringify({
        details: error?.details,
        error: error?.message || 'Unexpected server error.',
      }));
    }
  };
}

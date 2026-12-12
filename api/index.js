import { app, ensureServerReady } from '../server/src/app.js';

const routeKey = '__tarmac_path';

export default async function handler(req, res) {
  // Some runtimes pass the original URL. The rewrite also carries the route for
  // runtimes that expose only the function's destination URL.
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get(routeKey);
  if ((url.pathname === '/api/index.js' || url.pathname === '/api/index') && route !== null) {
    const segments = route.split('/');
    if (segments.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) {
      res.statusCode = 404;
      return res.end('Route not found');
    }
    url.pathname = '/api/' + segments.map(encodeURIComponent).join('/');
  }
  url.searchParams.delete(routeKey);
  req.url = url.pathname + url.search;

  try {
    await ensureServerReady();
  } catch (error) {
    // Initialization errors must never expose a database URL or credentials.
    console.error('TARMAC initialization failed:', error.code ?? error.name);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'TARMAC is temporarily unavailable' }));
  }
  return app(req, res);
}

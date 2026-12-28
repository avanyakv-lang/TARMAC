import { duringStartup, logStartupFailure, startupDiagnostics } from '../server/src/config/startup.js';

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

  let ready;
  try {
    const { ensureServerReady } = await duringStartup('load_modules', () => import('../server/src/app.js'));
    ready = await ensureServerReady();
  } catch (error) {
    const diagnostics = startupDiagnostics(error);
    logStartupFailure(error, diagnostics);
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const body = req.method === 'GET' && url.pathname === '/api/health'
      ? diagnostics : { error: 'TARMAC is temporarily unavailable' };
    return res.end(JSON.stringify(body));
  }
  return ready.app(req, res);
}

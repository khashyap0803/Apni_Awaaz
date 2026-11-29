// Apni Awaaz server: serves the PWA and a small, key-optional JSON API.
// Zero npm dependencies, so `docker compose up` always starts.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.js';
import { getConfig } from './config.js';
import { createApi, VERSION } from './api.js';
import { securityHeaders, sendJson } from './http.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
// Sample recordings of imitated dysarthric speech ("Try a sample voice").
const RECORDINGS_DIR = path.join(ROOT, 'recordings');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return sendJson(res, 400, { error: 'Bad path' });
  }
  if (rel.includes('\0')) return sendJson(res, 400, { error: 'Bad path' });
  let base = PUBLIC_DIR;
  let app = true;
  if (rel.startsWith('/recordings/')) {
    base = RECORDINGS_DIR;
    rel = rel.slice('/recordings'.length);
    app = false;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.normalize(path.join(base, rel));
  if (file !== base && !file.startsWith(base + path.sep)) return sendJson(res, 403, { error: 'Forbidden' });

  let info = await stat(file).catch(() => null);
  if (!info || !info.isFile()) {
    // Single-page app: unknown routes without an extension get the app shell.
    if (!app || path.extname(rel)) return sendJson(res, 404, { error: 'Not found' });
    file = path.join(PUBLIC_DIR, 'index.html');
    info = await stat(file);
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': info.size,
    // The service worker handles offline caching; always revalidate here.
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}

export function createServer(cfg) {
  const api = createApi(cfg);
  return http.createServer(async (req, res) => {
    try {
      securityHeaders(res, req);
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api.handle(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
      return await serveStatic(req, res, url.pathname);
    } catch (err) {
      console.error('[server]', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
      else res.end();
    }
  });
}

function banner(cfg) {
  const on = (v) => (v ? 'ON ' : 'off (key not set)');
  return [
    '',
    `  Apni Awaaz v${VERSION} is running`,
    `  Open  http://localhost:${cfg.port}`,
    '',
    '  On-device sound matcher ......... ON (no key needed)',
    `  Sarvam speech-to-text + voice ... ${on(cfg.sarvamKey)}`,
    `  Groq Whisper + LLM .............. ${on(cfg.groqKey)}`,
    '',
  ].join('\n');
}

// Started directly (node server/index.js) or by a process manager: pm2 runs
// its own launcher as argv[1] and passes the real script in pm_exec_path.
const entry = process.env.pm_exec_path || process.argv[1];
const isMain = !!entry && path.resolve(entry) === fileURLToPath(import.meta.url);
if (isMain) {
  loadEnv(path.join(ROOT, '.env'));
  const cfg = getConfig();
  const server = createServer(cfg);
  server.listen(cfg.port, cfg.host, () => console.log(banner(cfg)));
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

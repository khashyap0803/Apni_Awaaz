// Minimal .env loader (no dependencies). Values already set in the real
// environment win, except empty ones (docker compose passes empty strings).
import { existsSync, readFileSync } from 'node:fs';

export function loadEnv(file) {
  if (!existsSync(file)) return false;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    const quoted = /^(['"]).*\1$/.test(value);
    if (quoted) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    if (process.env[key] === undefined || process.env[key] === '') process.env[key] = value;
  }
  return true;
}

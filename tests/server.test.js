// The judges start the app with no keys: everything must still work.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';
import { getConfig } from '../server/config.js';
import { buildInterpretMessages, sanitizeInterpretation } from '../server/interpret.js';

let server;
let base;

before(async () => {
  server = createServer(getConfig({ PORT: '0' }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((r) => server.close(r)));

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('serves the app shell with security headers', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /Apni Awaaz/);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
});

test('unknown app routes fall back to the shell, missing files 404', async () => {
  assert.equal((await fetch(`${base}/progress`)).status, 200);
  assert.equal((await fetch(`${base}/js/nope.js`)).status, 404);
});

test('blocks path traversal', async () => {
  const res = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.ok([400, 403, 404].includes(res.status));
});

test('status reports every cloud engine as "key not set"', async () => {
  const data = await (await fetch(`${base}/api/status`)).json();
  assert.equal(data.ok, true);
  assert.equal(data.engines.onDevice.ready, true);
  for (const k of ['sarvamStt', 'whisperStt', 'llm', 'cloudTts']) {
    assert.equal(data.engines[k].ready, false);
    assert.match(data.engines[k].message, /not set/);
  }
});

test('cloud routes answer configured:false without keys', async () => {
  const wav = Buffer.alloc(4000).toString('base64');
  const t = await (await post('/api/transcribe', { audio: wav, lang: 'te' })).json();
  assert.equal(t.configured, false);
  const i = await (await post('/api/interpret', { transcripts: [{ engine: 'x', text: 'neel kaval' }] })).json();
  assert.equal(i.configured, false);
  const s = await (await post('/api/tts', { text: 'hello', lang: 'en' })).json();
  assert.equal(s.configured, false);
});

test('rejects bad input', async () => {
  assert.equal((await post('/api/transcribe', { lang: 'te' })).status, 400);
  const bad = await fetch(`${base}/api/interpret`, { method: 'POST', body: '{not json' });
  assert.equal(bad.status, 400);
  assert.equal((await fetch(`${base}/api/nothing`, { method: 'POST' })).status, 404);
});

test('LLM prompt includes history and sanitizer rejects unknown ids', () => {
  const input = {
    languageName: 'Telugu',
    transcripts: [{ engine: 'Sarvam', text: 'neel kaval' }],
    candidates: [{ id: 'te:water', text: 'నాకు నీళ్ళు కావాలి', score: 0.8 }],
    examples: [{ heard: 'neel kaali', meant: 'నాకు నీళ్ళు కావాలి', id: 'te:water' }],
  };
  const msgs = buildInterpretMessages(input);
  assert.match(msgs[1].content, /neel kaali/);
  const out = sanitizeInterpretation(
    { best_guess: 'నాకు నీళ్ళు కావాలి', alternatives: ['x', 'x', 'నాకు నీళ్ళు కావాలి'], confidence: 7, matched_phrase_id: 'evil' },
    new Set(['te:water'])
  );
  assert.equal(out.confidence, 1);
  assert.deepEqual(out.alternatives, ['x']);
  assert.equal(out.matched_phrase_id, null);
});

test('provider errors reach the browser only as short generic messages', async () => {
  const { publicError } = await import('../server/api.js');
  assert.equal(publicError({ status: 429, message: 'Rate limit reached for model in organization org_123' }), 'busy (rate limit), try again shortly');
  assert.equal(publicError({ status: 401 }), 'key rejected');
  assert.equal(publicError({ name: 'TimeoutError' }), 'timed out');
  assert.equal(publicError(new Error('org_secret details')), 'unavailable');
});

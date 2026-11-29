// Sample recordings, the dysarthria imitation that made them, and the server
// hardening that protects the keys on a public link.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/index.js';
import { getConfig } from '../server/config.js';
import { clientIp } from '../server/http.js';
import { dysarthric } from '../scripts/dysarthria.mjs';
import { extractFeatures, qualityCheck, SR } from '../public/js/audio/dsp.js';
import { rankPhrases } from '../public/js/engine/acoustic.js';
import { starterPhrases } from '../public/js/data/phrases.js';
import { word } from './helpers/synth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const servers = [];
async function start(env) {
  const server = createServer(getConfig({ PORT: '0', ...env }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
let base;
before(async () => {
  base = await start({});
});
after(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

test('sample recordings are served as audio, without the app-shell fallback', async () => {
  const mp3 = await fetch(`${base}/recordings/telugu/speak/01-water.mp3`);
  assert.equal(mp3.status, 200);
  assert.equal(mp3.headers.get('content-type'), 'audio/mpeg');
  const bytes = new Uint8Array(await mp3.arrayBuffer());
  assert.ok(bytes.length > 5000);
  assert.equal((await fetch(`${base}/recordings/telugu/speak/nope.mp3`)).status, 404);
  assert.equal((await fetch(`${base}/recordings/no-such-page`)).status, 404);
  const sneaky = await fetch(`${base}/recordings/..%2f.env`);
  assert.ok([400, 403, 404].includes(sneaky.status));
});

test('the sample manifest matches the phrases and the files on disk', () => {
  const m = JSON.parse(readFileSync(path.join(ROOT, 'recordings', 'samples.json'), 'utf8'));
  for (const lang of ['te', 'hi', 'en']) {
    const ids = new Set(starterPhrases(lang).map((p) => p.id));
    const essentials = m[lang].phrases.filter((p) => p.essential);
    assert.equal(essentials.length, 10, lang);
    for (const p of m[lang].phrases) {
      assert.ok(ids.has(p.id), `${p.id} is a starter phrase`);
      assert.equal(p.teach.length, 2);
      for (const f of [...p.teach, p.test]) assert.ok(existsSync(path.join(ROOT, 'recordings', f)), f);
    }
    for (const p of essentials) assert.ok(p.heard.some(Boolean), `${p.id} has what speech-to-text heard`);
  }
});

test('X-Forwarded-For is only trusted behind a known proxy', () => {
  const req = { headers: { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }, socket: { remoteAddress: '9.9.9.9' } };
  assert.equal(clientIp(req), '9.9.9.9');
  assert.equal(clientIp(req, true), '1.2.3.4');
  assert.equal(getConfig({ TRUST_PROXY: '1' }).trustProxy, true);
  assert.equal(getConfig({}).trustProxy, false);
});

test('a global cap stops many visitors together from draining the keys', async () => {
  const url = await start({ RATE_LIMIT_PER_MIN: '100', GLOBAL_RATE_LIMIT_PER_MIN: '2' });
  const call = () => fetch(`${url}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi","lang":"en"}' });
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 429);
});

test('the LLM is not called when there is nothing to interpret', async () => {
  const url = await start({ GROQ_API_KEY: 'test-key-not-used' });
  const res = await fetch(`${url}/api/interpret`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 400);
});

test('dysarthria imitation: slower, louder-safe, repeatable, and each take differs', () => {
  const clear = word(['a', 'i', 'u', 'o'], { pad: 0.2 });
  const a = dysarthric(clear, SR, { severity: 'severe', seed: 5, takeSeed: 1 });
  const again = dysarthric(clear, SR, { severity: 'severe', seed: 5, takeSeed: 1 });
  const b = dysarthric(clear, SR, { severity: 'severe', seed: 5, takeSeed: 2 });
  assert.deepEqual(a, again);
  assert.notDeepEqual(a, b);
  assert.ok(a.length > clear.length * 1.3, 'speech is slowed down');
  assert.ok(a.every((v) => Math.abs(v) <= 0.95), 'never clips');
  assert.equal(qualityCheck(extractFeatures(a, SR).analysis), 'ok');
});

test('the sound model tells imitated phrases apart after two takes each', () => {
  const vocab = { water: ['a', 'i', 'u'], pain: ['u', 'a', 'i'], help: ['i', 'e', 'a'], fine: ['o', 'u'] };
  const templates = [];
  for (const [id, seq] of Object.entries(vocab)) {
    const clear = word(seq, { seed: id.length });
    for (const takeSeed of [1, 2]) templates.push({ phraseId: id, feat: extractFeatures(dysarthric(clear, SR, { severity: 'moderate', seed: id.length * 7, takeSeed })).feat });
  }
  for (const [id, seq] of Object.entries(vocab)) {
    const test = dysarthric(word(seq, { seed: id.length, stretch: 1.1 }), SR, { severity: 'moderate', seed: id.length * 7, takeSeed: 3 });
    assert.equal(rankPhrases(extractFeatures(test).feat, templates)[0].phraseId, id);
  }
});

test('a phrase keeps at most 16 recordings, dropping ones learned from use before taught ones', async () => {
  const { profile } = await import('../public/js/profile.js');
  const warn = console.warn;
  console.warn = () => {};
  await profile.load();
  console.warn = warn;
  await profile.ensureStarter('en');
  const feat = extractFeatures(word(['a', 'i'])).feat;
  for (let i = 0; i < 4; i++) await profile.addSample({ phraseId: 'en:water', feat, source: 'teach' });
  for (let i = 0; i < 20; i++) await profile.addSample({ phraseId: 'en:water', feat, source: 'confirm' });
  const recs = profile.recordingsFor('en:water');
  assert.equal(recs.length, 16);
  assert.equal(recs.filter((r) => r.source === 'teach').length, 4);

  // Removing a sample voice keeps the person's own recordings.
  await profile.addSample({ phraseId: 'en:pain', feat, source: 'sample' });
  await profile.saveSettings({ sampleVoice: { en: true } });
  await profile.removeSampleVoice('en');
  assert.equal(profile.recordingsFor('en:pain').length, 0);
  assert.equal(profile.recordingsFor('en:water').length, 16);
  assert.equal(profile.settings.sampleVoice.en, undefined);
});

test('after the feature method changes, saved recordings are re-measured from their audio', async () => {
  const { profile } = await import('../public/js/profile.js');
  const { encodeWav } = await import('../public/js/audio/wav.js');
  const warn = console.warn;
  console.warn = () => {};
  await profile.load();
  console.warn = warn;
  await profile.ensureStarter('hi');
  const x = word(['a', 'i', 'u'], { pad: 0.3 });
  const stale = { frames: 3, dims: 26, data: new Float32Array(78) };
  const s = await profile.addSample({ phraseId: 'hi:water', feat: stale, audio: new Blob([encodeWav(x, SR)], { type: 'audio/wav' }), source: 'teach' });
  const n = await profile.refreshFeatures();
  assert.ok(n >= 1);
  const fresh = profile.samples.get(s.id).feat;
  assert.notEqual(fresh.frames, 3);
  assert.equal(fresh.frames, extractFeatures(x, SR).feat.frames);
});

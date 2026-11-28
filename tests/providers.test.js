// Groq fallbacks (with a fake Groq API) and when the LLM is worth calling.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { groqChatJson } from '../server/providers/groq.js';
import { ProviderError } from '../server/providers/common.js';
import { llmNeeded } from '../public/js/engine/recognizer.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// Replies are consumed in order; each call records the model and JSON mode.
function fakeGroq(replies) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ model: body.model, json: !!body.response_format });
    const [status, payload] = replies.shift();
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}
const ok = (obj) => [200, { choices: [{ message: { content: obj } }] }];
const err = (status, message) => [status, { error: { message } }];
const MODELS = ['big', 'small'];
const msgs = [{ role: 'user', content: 'x' }];

test('"Failed to generate JSON" retries the same model without JSON mode', async () => {
  const calls = fakeGroq([err(400, 'Failed to generate JSON. Please adjust your prompt.'), ok('Here you go: ```json\n{"best_guess":"నాకు నీళ్ళు కావాలి"}\n```')]);
  const out = await groqChatJson({ key: 'k', models: MODELS, messages: msgs });
  assert.equal(out.model, 'big');
  assert.equal(out.json.best_guess, 'నాకు నీళ్ళు కావాలి');
  assert.deepEqual(calls, [{ model: 'big', json: true }, { model: 'big', json: false }]);
});

test('a rate-limited model falls through to the next one', async () => {
  const calls = fakeGroq([err(429, 'Rate limit reached on tokens per minute'), ok('{"best_guess":"मुझे पानी चाहिए"}')]);
  const out = await groqChatJson({ key: 'k', models: MODELS, messages: msgs });
  assert.equal(out.model, 'small');
  assert.equal(calls.length, 2);
});

test('when every model is rate-limited, the real 429 is thrown (for the server cool-down)', async () => {
  fakeGroq([err(429, 'busy'), err(429, 'busy')]);
  await assert.rejects(groqChatJson({ key: 'k', models: MODELS, messages: msgs }), (e) => e instanceof ProviderError && e.status === 429);
});

test('other errors (e.g. a rejected key) stop immediately', async () => {
  const calls = fakeGroq([err(401, 'Invalid API Key')]);
  await assert.rejects(groqChatJson({ key: 'k', models: MODELS, messages: msgs }), (e) => e.status === 401);
  assert.equal(calls.length, 1);
});

test('the LLM is skipped only when the on-device engines are already sure', () => {
  const cand = [{ key: 'a' }];
  assert.equal(llmNeeded({ candidates: cand, tops: { acoustic: 'a', text: 'a' }, confidence: 0.85 }), false);
  assert.equal(llmNeeded({ candidates: cand, tops: { acoustic: 'a', text: 'b' }, confidence: 0.85 }), true);
  assert.equal(llmNeeded({ candidates: cand, tops: { acoustic: 'a' }, confidence: 0.95 }), false);
  assert.equal(llmNeeded({ candidates: cand, tops: { text: 'a' }, confidence: 0.7 }), true);
  assert.equal(llmNeeded({ candidates: [], tops: {}, confidence: 0 }), true);
});

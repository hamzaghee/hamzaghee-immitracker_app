/**
 * The model fallback chain, against a stubbed Generative Language API: no
 * network, no real key. Which failures move on to the next model, and which
 * stop at once so a configuration error is not hidden behind the fallbacks.
 *
 * llm.js reads its settings when it is imported, so they are set first. The
 * test runner gives each file its own process, so this touches no other test.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

delete process.env.LLM_PROVIDER;
delete process.env.LLM_API_BASE;
process.env.GOOGLE_API_KEY = 'test-key-not-real';
process.env.LLM_MODEL = 'model-a';
process.env.LLM_FALLBACK_MODELS = 'model-b,model-c';

const { generateJson } = await import('../src/pipeline/llm.js');

/** A fake fetch: each model gets the reply listed for it; records the order called. */
function stubApi(replies) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const model = decodeURIComponent(String(url).match(/models\/([^:]+):generateContent/)[1]);
    calls.push(model);
    const r = replies[model];
    if (r.status) return { ok: false, status: r.status, json: async () => ({ error: { message: r.message } }) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ finishReason: r.finish ?? 'STOP', content: { parts: [{ text: r.text ?? '' }] } }],
      }),
    };
  };
  return calls;
}

const run = () => generateJson({ prompt: 'p', schema: {}, deadline: Date.now() + 60000 });
const good = { text: '{"answer":42}' };

test('a reply that is not JSON falls back to the next model', async () => {
  const calls = stubApi({ 'model-a': { text: 'Here is my reasoning, in prose.' }, 'model-b': good });
  const r = await run();
  assert.deepEqual(calls, ['model-a', 'model-b']);
  assert.equal(r.ok, true);
  assert.equal(r.model, 'model-b');
  assert.deepEqual(r.json, { answer: 42 });
});

test('a reply cut short or empty falls back too', async () => {
  let calls = stubApi({ 'model-a': { finish: 'MAX_TOKENS', text: '{"answ' }, 'model-b': good });
  assert.equal((await run()).model, 'model-b');
  assert.deepEqual(calls, ['model-a', 'model-b']);

  calls = stubApi({ 'model-a': { text: '   ' }, 'model-b': { finish: 'SAFETY' }, 'model-c': good });
  assert.equal((await run()).model, 'model-c');
  assert.deepEqual(calls, ['model-a', 'model-b', 'model-c']);
});

test('a busy model still falls back, as before', async () => {
  const calls = stubApi({ 'model-a': { status: 503, message: 'overloaded' }, 'model-b': good });
  assert.equal((await run()).model, 'model-b');
  assert.deepEqual(calls, ['model-a', 'model-b']);
});

test('a configuration error stops at once instead of hiding behind the fallbacks', async () => {
  const calls = stubApi({ 'model-a': { status: 404, message: 'model not found' }, 'model-b': good });
  const r = await run();
  assert.deepEqual(calls, ['model-a']);
  assert.equal(r.ok, false);
  assert.match(r.reason, /model-a: model not found/);
});

test('when every model fails, the reason says why', async () => {
  stubApi({ 'model-a': { status: 503, message: 'busy' }, 'model-b': { status: 429, message: 'busy' }, 'model-c': { status: 503, message: 'busy' } });
  assert.match((await run()).reason, /^All 3 models were busy \(model-a, model-b, model-c\)/);

  stubApi({ 'model-a': { status: 503, message: 'busy' }, 'model-b': { text: 'prose' }, 'model-c': { text: 'more prose' } });
  assert.match((await run()).reason, /^None of the 3 models gave a usable answer \(model-a, model-b, model-c\)/);
});

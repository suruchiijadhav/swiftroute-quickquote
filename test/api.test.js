import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../api/parse.js';

const call = async (messages = [{ from: 'customer', text: '2 boxes' }]) =>
  (await POST(new Request('http://x/api/parse', { method: 'POST', body: JSON.stringify({ messages }) }))).json();
const realFetch = globalThis.fetch;
const realError = console.error;
const isGroq = (url) => url.includes('groq.com');
const gemini = (text) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
const groq = (text) => Response.json({ choices: [{ message: { content: text } }] });
const hang = (signal) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
const BOX = '{"from":"Dubai","items":[{"type":"box","qty":2}],"price":1}';

test.beforeEach(() => { process.env.GEMINI_API_KEY = 'g'; process.env.GROQ_API_KEY = 'q'; console.error = () => {}; });
test.afterEach(() => {
  globalThis.fetch = realFetch; console.error = realError;
  delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY;
});

test('no keys', async () => {
  delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY;
  assert.deepEqual(await call(), { ok: false, reason: 'no_key' });
});
test('Gemini answers alone, and a price is ignored', async () => {
  globalThis.fetch = async (url) => (isGroq(url) ? assert.fail('Groq not needed') : gemini(BOX));
  const { ok, fields, attempts } = await call();
  assert.equal(ok, true);
  assert.deepEqual(fields.items, [{ type: 'box', qty: 2 }]);
  assert.equal('price' in fields, false);
  assert.deepEqual(attempts, [{ provider: 'gemini', result: 200 }]);
});
test('Groq takes over when Gemini errors, hangs or talks nonsense', async () => {
  for (const bad of [async () => new Response('', { status: 503 }), (s) => hang(s), async () => gemini('sorry')]) {
    globalThis.fetch = (url, { signal }) => (isGroq(url) ? Promise.resolve(groq(BOX)) : bad(signal));
    const { ok, model } = await call();
    assert.equal(ok, true);
    assert.equal(model, 'openai/gpt-oss-120b');
  }
});
test('a slow Gemini can still win if Groq fails', async () => {
  globalThis.fetch = async (url) => {
    if (isGroq(url)) return new Response('', { status: 429 });
    await new Promise((r) => setTimeout(r, 2300));
    return gemini(BOX);
  };
  assert.equal((await call()).ok, true);
});
test('works with only one key set', async () => {
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = async (url) => (isGroq(url) ? groq(BOX) : assert.fail('no Gemini key'));
  assert.equal((await call()).ok, true);
});
test('both failing reports failure, so the browser uses its rules', async () => {
  globalThis.fetch = async () => new Response('', { status: 429 });
  const { ok, reason, attempts } = await call();
  assert.deepEqual([ok, reason, attempts.length], [false, 'ai_failed', 2]);
});
test('rejects oversized input before calling any AI', async () => {
  globalThis.fetch = () => assert.fail('should not be called');
  assert.equal((await call([{ from: 'customer', text: 'x'.repeat(8001) }])).reason, 'bad_request');
});

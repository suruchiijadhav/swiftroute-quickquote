import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../api/parse.js';

const call = async (messages = [{ from: 'customer', text: '2 boxes' }]) =>
  (await POST(new Request('http://x/api/parse', { method: 'POST', body: JSON.stringify({ messages }) }))).json();
const realFetch = globalThis.fetch;
const gemini = (text) => async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] });

test.beforeEach(() => { process.env.GEMINI_API_KEY = 'test'; console.error = () => {}; });
test.afterEach(() => { globalThis.fetch = realFetch; delete process.env.GEMINI_API_KEY; });

test('no key', async () => {
  delete process.env.GEMINI_API_KEY;
  assert.deepEqual(await call(), { ok: false, reason: 'no_key' });
});
test('good reply becomes the shared shape, and a price is ignored', async () => {
  globalThis.fetch = gemini('{"from":"Dubai","to":null,"date":null,"slot":null,"items":[{"type":"box","qty":2}],"otherItems":[],"fragile":false,"price":1}');
  const { ok, fields } = await call();
  assert.equal(ok, true);
  assert.deepEqual(fields.missing, ['date', 'to']);
  assert.equal('price' in fields, false);
});
test('quota, bad JSON and network errors all report failure', async () => {
  globalThis.fetch = async () => new Response('', { status: 429 });
  assert.equal((await call()).reason, 'quota');
  globalThis.fetch = gemini('sorry, I cannot');
  assert.equal((await call()).reason, 'llm_error');
  globalThis.fetch = async () => { throw new TypeError('network'); };
  assert.equal((await call()).reason, 'llm_error');
});
test('rejects oversized input before calling the LLM', async () => {
  globalThis.fetch = () => assert.fail('should not be called');
  assert.equal((await call([{ from: 'customer', text: 'x'.repeat(2001) }])).reason, 'bad_request');
});

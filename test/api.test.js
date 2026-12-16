import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../api/parse.js';

const call = async (messages = [{ from: 'customer', text: '2 boxes' }]) =>
  (await POST(new Request('http://x/api/parse', { method: 'POST', body: JSON.stringify({ messages }) }))).json();
const realFetch = globalThis.fetch;
const realError = console.error;
const claude = (text, stop_reason = 'end_turn') => Response.json({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason,
  content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }],
  usage: { input_tokens: 1, output_tokens: 1 },
});
const error = (status) => Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status, headers: { 'retry-after-ms': '1' } });

test.beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; console.error = () => {}; });
test.afterEach(() => { globalThis.fetch = realFetch; console.error = realError; delete process.env.ANTHROPIC_API_KEY; });

test('no key', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  assert.deepEqual(await call(), { ok: false, reason: 'no_key' });
});
test('good reply becomes the shared shape, and a price is ignored', async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return claude('{"from":"Dubai","to":null,"date":null,"slot":null,"items":[{"type":"box","qty":2}],"otherItems":[],"fragile":false,"price":1}');
  };
  const { ok, fields } = await call();
  assert.equal(ok, true);
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.deepEqual(fields.missing, ['date', 'to']);
  assert.equal('price' in fields, false);
});
test('a busy reply is retried', async () => {
  let n = 0;
  globalThis.fetch = async () => (n++ ? claude('{"items":[]}') : error(529));
  assert.equal((await call()).ok, true);
  assert.equal(n, 2);
});
test('every failure reports a reason instead of throwing', async () => {
  const reason = async (reply) => { globalThis.fetch = async () => reply(); return (await call()).reason; };
  assert.equal(await reason(() => error(401)), 'bad_key');
  assert.equal(await reason(() => error(429)), 'quota');
  assert.equal(await reason(() => error(500)), 'llm_error');
  assert.equal(await reason(() => claude('not json')), 'llm_error');
  assert.equal(await reason(() => claude('{"items":[]}', 'refusal')), 'llm_error');
});
test('rejects oversized input before calling the AI', async () => {
  globalThis.fetch = () => assert.fail('should not be called');
  assert.equal((await call([{ from: 'customer', text: 'x'.repeat(8001) }])).reason, 'bad_request');
});

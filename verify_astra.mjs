import assert from 'node:assert/strict';
import handler from './api/interpret.js';
import { ASTRA, aiInterpret, getAiModelId, setAiModelId, unlockAstra } from './src/ai.js';

const sample = { model: ASTRA, palace: '震', symbols: ['乙'] };
const pin = '0314';
let calls = 0, upstream;
async function request(body, headers = {}) {
  const res = { status(code) { this.code = code; return this; }, json(value) { this.value = value; } };
  await handler({ method: 'POST', body, headers }, res);
  return Response.json(res.value, { status: res.code });
}
globalThis.fetch = async (url, options) => {
  if (url === '/api/interpret') return request(JSON.parse(options.body), options.headers);
  calls++;
  upstream = { url, headers: options.headers, body: JSON.parse(options.body) };
  const response = { status: 'completed', usage: { input_tokens: 14, output_tokens: 8 },
    output: [{ type: 'message', content: [{ type: 'output_text', text: '解讀完成' }] }] };
  return new Response('data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n');
};
delete process.env.DEEPCLUB_API_KEY;
assert.equal((await request(sample)).status, 503);
process.env.DEEPCLUB_API_KEY = 'mock-key';
process.env.DEEPCLUB_PIN = pin;
assert.equal((await request(sample)).status, 403);
await assert.rejects(unlockAstra('0000'));
assert.notEqual(getAiModelId(), ASTRA);
await unlockAstra(pin);
assert.equal(calls, 0);
assert.equal(getAiModelId(), ASTRA);
const out = await aiInterpret({ ...sample, question: '追問' });
assert.equal(out.text, '解讀完成');
assert.deepEqual(out.usage, { pt: 14, ct: 8 });
assert.equal(upstream.url, 'https://deepclub.net/v1/responses');
assert.equal(upstream.headers.Authorization, 'Bearer mock-key');
assert.equal(upstream.headers['x-astra-pin'], undefined);
assert.equal(upstream.body.model, ASTRA);
assert.equal(upstream.body.reasoning.effort, 'max');
assert.equal(upstream.body.store, false);
assert.match(upstream.body.input.at(-1).content, /追問/);
setAiModelId('deepseek-v4-flash');
assert.notEqual(getAiModelId(), ASTRA);
for (let i = 0; i < 5; i++) assert.equal((await request(sample)).status, 403);
assert.equal((await request(sample)).status, 429);
assert.equal(calls, 1);
console.log('Astra PIN, lock, throttling, analysis, follow-up, usage: passed');

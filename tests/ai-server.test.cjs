const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');

const sample = {
  scene: '通勤',
  candidates: [{ id: 'look-0', pieces: [{ category: 'top', color: '白色', season: '四季' }] }]
};

async function start(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

function post(url, payload, headers = {}) {
  return fetch(url + '/api/wardrobe-ai', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload)
  });
}

test('unconfigured server exposes its status and rejects AI requests', async t => {
  const { createWardrobeServer } = await import('../web/ai-server.mjs');
  const url = await start(t, createWardrobeServer({}));
  const status = await fetch(url + '/api/wardrobe-ai/status');
  assert.deepEqual(await status.json(), { configured: false });
  assert.equal((await post(url, sample)).status, 503);
});

test('forwards only scene and categorical fields to the configured mock gateway', async t => {
  const { createWardrobeServer } = await import('../web/ai-server.mjs');
  const requests = [];
  const gateway = await start(t, createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, authorization: req.headers.authorization, body: JSON.parse(body) });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: '{"candidateId":"1","reason":"白色上衣干净利落，适合通勤。"}' } }] }));
  }));
  const url = await start(t, createWardrobeServer({
    WARDROBE_AI_BASE_URL: gateway + '/gateway/v1/', WARDROBE_AI_API_KEY: 'test-key', WARDROBE_AI_MODEL: 'test-model'
  }));
  const status = await fetch(url + '/api/wardrobe-ai/status');
  assert.deepEqual(await status.json(), { configured: true });
  assert.equal((await post(url, sample, { origin: 'https://outside.invalid' })).status, 403);
  assert.equal((await post(url, { ...sample, candidates: [{ id: 'x', pieces: [{ category: 'photo payload' }] }] })).status, 400);
  const response = await post(url, { ...sample, photos: ['private-photo'], candidates: [{
    ...sample.candidates[0], pieces: [{ ...sample.candidates[0].pieces[0], name: 'private-name' }]
  }] });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { candidateId: 'look-0', reason: '白色上衣干净利落，适合通勤。' });
  assert.equal(requests.length, 1);
  const request = requests[0];
  assert.equal(request.path, '/gateway/v1/chat/completions');
  assert.equal(request.authorization, 'Bearer test-key');
  assert.equal(request.body.model, 'test-model');
  assert.deepEqual(JSON.parse(request.body.messages[1].content), {
    ...sample, candidates: [{ ...sample.candidates[0], id: '1' }]
  });
});

test('rejects an unknown gateway choice or an oversized body without returning gateway details', async t => {
  const { createWardrobeServer } = await import('../web/ai-server.mjs');
  const gateway = await start(t, createServer((req, res) => {
    req.resume();
    res.end(JSON.stringify({ choices: [{ message: { content: '{"candidateId":"outside","reason":"private-error"}' } }] }));
  }));
  const url = await start(t, createWardrobeServer({
    WARDROBE_AI_BASE_URL: gateway, WARDROBE_AI_API_KEY: 'test-key', WARDROBE_AI_MODEL: 'test-model'
  }));
  const invalid = await post(url, sample);
  assert.equal(invalid.status, 502);
  assert.doesNotMatch(await invalid.text(), /private-error|test-key/);
  assert.equal((await post(url, { payload: 'x'.repeat(64_000) })).status, 413);
});

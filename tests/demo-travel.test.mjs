import { test } from 'node:test';
import assert from 'node:assert/strict';
import proxy from '../cloudflare/worker.mjs';
import { travelLookup } from '../cloudflare/travel.mjs';

const env = { ORIGIN_HOST: 'example.test', ORIGIN_PASSWORD: 'test-only', MOIM_TRAVEL_TOKEN: 'internal-only' };

test('공개 주소에서는 여행 전용 경로와 인증 헤더 전달을 차단한다', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
  const headers = { 'X-Moim-Travel': 'client' };
  const post = p => proxy.fetch(new Request('https://public.test' + p, { method: 'POST', headers }), env);
  assert.equal((await post('/api/demo-travel')).status, 404);
  assert.equal((await post('/api/demo-travel/?test')).status, 404);
  assert.equal(fetch.mock.callCount(), 0);
  await post('/api/profile/address');
  assert.equal(fetch.mock.calls[0].arguments[1].headers.has('X-Moim-Travel'), false);
});

test('데모 여행 조회는 고정 주소만 호출하고 응답 헤더와 쿠키를 돌려주지 않는다', async t => {
  const road = { outboundMeters: 8190, returnMeters: 7834 };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(road, {
    headers: { 'Set-Cookie': 'internal=secret' },
  }));
  const input = { action: 'road', origin: '서울 중구 세종대로 110', destination: '서울 성동구 뚝섬로 273', waypoints: [] };
  assert.deepEqual(await travelLookup(env, input), { status: 200, value: road });
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://example.test/api/demo-travel');
  assert.equal(init.redirect, 'manual');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['X-Moim-Travel'], env.MOIM_TRAVEL_TOKEN);
  assert.equal(new Headers(init.headers).has('Cookie'), false);
  assert.deepEqual(JSON.parse(init.body), input);
});

test('조회 설정 누락, 과대 요청과 원본 서버 오류는 외부에 내부 값을 드러내지 않는다', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'hidden' }, { status: 401 }));
  assert.equal((await travelLookup({}, {})).status, 502);
  assert.equal((await travelLookup(env, { query: 'a'.repeat(10001) })).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
  const invalid = await travelLookup(env, {});
  assert.equal(invalid.status, 502);
  assert(!JSON.stringify(invalid).includes('hidden'));
  fetch.mock.mockImplementationOnce(async () => Response.json({ error: '도로명 확인' }, { status: 422 }));
  assert.deepEqual(await travelLookup(env, {}), { status: 422, value: { error: '도로명 확인' } });
  fetch.mock.mockImplementationOnce(async () => { throw new Error('hidden'); });
  assert.deepEqual(await travelLookup(env, {}), invalid);
});

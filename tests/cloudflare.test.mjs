import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.mjs';

const site = 'https://meeting.example';
const env = {
  ORIGIN_HOST: 'mini.example',
  ORIGIN_PASSWORD: 'test-only',
  LOGIN_LIMIT: { limit: async () => ({ success: true }) },
};
const proxy = (path, init, overrides) =>
  worker.fetch(new Request(site + path, init), { ...env, ...overrides });

test('경로와 쿼리는 보존하고 인증 정보는 지정한 HTTPS 원본에만 보낸다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
  const headers = {
    Host: 'other.example', Authorization: 'Bearer client', Cookie: 'moim_admin=dummy',
    Forwarded: 'proto=http', 'X-Forwarded-Host': 'other.example',
    'X-Forwarded-Proto': 'http', 'X-Real-IP': '192.0.2.1',
    'X-Middleware-Subrequest': 'test', 'Proxy-Authorization': 'test', 'X-Moim-Deployment': 'other',
  };
  const path = '//other.example/data?a=1&a=2&b=%2F';
  const response = await proxy(path, { headers });
  assert.equal(response.status, 200);
  const [url, init] = upstream.mock.calls[0].arguments;
  assert.equal(String(url), 'https://mini.example' + path);
  assert.equal(init.redirect, 'manual');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.headers.get('Authorization'), 'Basic ' + btoa('moim-worker:test-only'));
  assert.equal(init.headers.get('Cookie'), headers.Cookie);
  assert.equal(init.headers.get('X-Forwarded-Proto'), 'https');
  assert.equal(init.headers.get('X-Moim-Deployment'), 'live');
  for (const key of ['Host', 'Forwarded', 'X-Forwarded-Host', 'X-Real-IP', 'X-Middleware-Subrequest', 'Proxy-Authorization']) {
    assert.equal(init.headers.has(key), false, key);
  }
});

test('HTTP 조회는 HTTPS로 안내하고 HTTP 쓰기, 외부 사이트 쓰기, 설정 누락은 원본 호출 전에 차단한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response());
  const url = 'http://meeting.example/api/ledger?id=1';
  const redirect = await worker.fetch(new Request(url), env);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('Location'), site + '/api/ledger?id=1');
  assert.equal((await worker.fetch(new Request(url, { method: 'POST' }), env)).status, 403);
  for (const headers of [{ Origin: 'https://other.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await proxy('/api/ledger', { method: 'DELETE', headers })).status, 403);
  }
  assert.equal((await proxy('/', {}, { ORIGIN_PASSWORD: '' })).status, 503);
  assert.equal((await proxy('/', {}, { ORIGIN_HOST: '' })).status, 503);
  assert.equal(upstream.mock.callCount(), 0);
});

test('로그인 시도 제한은 Cloudflare 접속 IP를 기준으로 적용한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response());
  const limit = t.mock.fn(async () => ({ success: false }));
  const headers = { 'CF-Connecting-IP': '192.0.2.1', 'X-Forwarded-For': '192.0.2.2' };
  for (const path of ['/api/auth', '/api/auth/?action=login', '/api/profile']) {
    const response = await proxy(path, { method: 'POST', headers }, { LOGIN_LIMIT: { limit } });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
  assert.deepEqual(limit.mock.calls.map(c => c.arguments[0].key), ['192.0.2.1', '192.0.2.1', '192.0.2.1']);
  assert.equal(upstream.mock.callCount(), 0);
});

test('내부 이동 주소는 공개 주소로 고치고 외부 리디렉션과 원본 인증 오류는 감춘다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('unexpected', { status: 500 }));
  for (const location of ['/ledger?q=1', 'https://mini.example/ledger?q=1', '//other.example/']) {
    upstream.mock.mockImplementationOnce(async () => new Response(null, { status: 307, headers: { location } }));
    const response = await proxy('/');
    if (location.startsWith('//')) {
      assert.equal(response.status, 502);
      assert.equal(response.headers.has('Location'), false);
    } else {
      assert.equal(response.status, 307);
      assert.equal(response.headers.get('Location'), site + '/ledger?q=1');
    }
  }
  upstream.mock.mockImplementationOnce(async () => new Response('private', {
    status: 401, headers: { 'WWW-Authenticate': 'Basic realm="private"' },
  }));
  const error = await proxy('/');
  assert.equal(error.status, 502);
  assert.equal(error.headers.has('WWW-Authenticate'), false);
  assert.doesNotMatch(await error.text(), /private/);
});

test('로그인 쿠키를 분리해 Secure를 적용하고 개인 응답의 공개 캐싱을 막는다', async (t) => {
  const headers = new Headers({ 'Cache-Control': 'public, max-age=3600' });
  headers.append('Set-Cookie', 'moim_admin=dummy; HttpOnly; SameSite=Strict');
  headers.append('Set-Cookie', 'second=value; Secure; HttpOnly');
  t.mock.method(globalThis, 'fetch', async () => new Response('ok', { headers }));
  const response = await proxy('/api/auth', { method: 'POST', headers: { Origin: site } });
  assert.deepEqual(response.headers.getSetCookie(), [
    'moim_admin=dummy; HttpOnly; SameSite=Strict; Secure',
    'second=value; Secure; HttpOnly',
  ]);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
});

test('파일 업로드와 다운로드는 본문을 스트림으로 전달하고 정적 리소스만 캐시한다', async (t) => {
  const cache = 'public, max-age=31536000, immutable';
  const bytes = new Uint8Array([0, 255, 1, 7]);
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(bytes, {
    headers: { 'Cache-Control': cache },
  }));
  const request = new Request(site + '/api/upload', {
    method: 'POST', headers: { Origin: site }, body: bytes,
  });
  const response = await worker.fetch(request, env);
  const call = upstream.mock.calls[0];
  assert.equal(call.arguments[1].body, request.body);
  assert.equal(response.body, (await call.result).body);
  assert.deepEqual(await response.bytes(), bytes);
  assert.equal((await proxy('/api/uploads/image.jpg')).headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await proxy('/_next/static/chunk.js')).headers.get('Cache-Control'), cache);
});

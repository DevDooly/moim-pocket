import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getRoadDistance, RoadError } from '../src/lib/road-provider.ts';

function fixture(t, handler) {
  const old = process.env.KAKAO_REST_API_KEY;
  process.env.KAKAO_REST_API_KEY = 'test-only-key';
  t.after(() => {
    if (old === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = old;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (raw, init) => {
    const url = new URL(raw);
    calls.push({ url, init });
    return handler(url.pathname, url.searchParams);
  });
  return calls;
}

const origin = '(12345) 가상시 모임로123번길 1-2, 105동 908호';
const dest = '가상시 정산동 48';
const point = (x, kind = 'ROAD_ADDR') =>
  Response.json({
    meta: { total_count: 1 },
    documents: [{ x: String(x), y: '37', address_type: kind }],
  });
const ok = (distance) => Response.json({ routes: [{ result_code: 0, summary: { distance } }] });
const empty = () => Response.json({ meta: { total_count: 0 }, documents: [] });
const hasStatus = (code) => (e) => e instanceof RoadError && e.status === code;

test('도로명과 지번을 우선하고 두 방향의 경유 순서와 도로 거리를 구분한다', async (t) => {
  const calls = fixture(t, (path, params) => {
    if (path === '/v1/directions') return ok(params.get('origin') === '127,37' ? 17024 : 18082);
    if (path.endsWith('keyword.json')) return point(128);
    switch (params.get('query')) {
      case '가상시 모임로123번길 1-2':
        return point(127);
      case '가상 휴게소':
        return empty();
      case '가상시 두번째길 3':
        return point(129);
      case dest:
        return point(130, 'REGION_ADDR');
    }
  });
  const stops = ['가상 휴게소', '가상시 두번째길 3'];
  const result = await getRoadDistance(origin, dest, stops);
  assert.deepEqual(result, { outboundMeters: 17024, returnMeters: 18082 });
  assert.deepEqual(stops, ['가상 휴게소', '가상시 두번째길 3']);
  for (const { url, init } of calls) {
    assert.equal(init.headers.Authorization, 'KakaoAK test-only-key');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.doesNotMatch(decodeURIComponent(url.search), /test-only-key|105동|908호|12345/);
  }
  const nav = calls
    .filter((c) => c.url.host === 'apis-navi.kakaomobility.com')
    .map((c) => Object.fromEntries(c.url.searchParams));
  assert.deepEqual(nav, [
    {
      origin: '127,37',
      destination: '130,37',
      waypoints: '128,37|129,37',
      summary: 'true',
      priority: 'RECOMMEND',
    },
    {
      origin: '130,37',
      destination: '127,37',
      waypoints: '129,37|128,37',
      summary: 'true',
      priority: 'RECOMMEND',
    },
  ]);
});

test('상세 주소를 제거하며 경유지가 없으면 경유지 파라미터를 보내지 않는다', async (t) => {
  const calls = fixture(t, (path, params) =>
    path === '/v1/directions' ? ok(1000) : point(params.get('query') === dest ? 128 : 127),
  );
  await getRoadDistance('가상시 일동 25-1 107동 1401호 (아파트)', dest);
  assert.equal(calls[0].url.searchParams.get('query'), '가상시 일동 25-1');
  assert.ok(calls.every((c) => !c.url.searchParams.has('waypoints')));
});

test('키 미설정, 불완전한 집 주소, 경유지 초과 시 요청을 보내지 않는다', async (t) => {
  const calls = fixture(t, () => ok(500));
  await assert.rejects(getRoadDistance('가상시 모임로', dest), hasStatus(422));
  await assert.rejects(getRoadDistance(origin, dest, Array(6).fill('가상 휴게소')), hasStatus(400));
  delete process.env.KAKAO_REST_API_KEY;
  await assert.rejects(getRoadDistance(origin, dest), hasStatus(503));
  assert.equal(calls.length, 0);
});

test('집 주소는 키워드로 대체하지 않는다', async (t) => {
  const calls = fixture(t, (_, params) => (params.get('query') === dest ? point(128) : empty()));
  await assert.rejects(getRoadDistance(origin, dest), hasStatus(422));
  assert.ok(calls.every((c) => c.url.pathname.endsWith('address.json')));
});

test('모호한 주소 검색 결과는 거절한다', async (t) => {
  const results = fixture(t, () => Response.json({ meta: { total_count: 2 }, documents: [] }));
  await assert.rejects(getRoadDistance(origin, dest), hasStatus(422));
  assert.ok(results.every((c) => c.url.pathname.endsWith('address.json')));
});

test('귀로 실패 시 편도 거리의 두 배로 대체하지 않는다', async (t) => {
  fixture(t, (path, params) => {
    if (path !== '/v1/directions') return point(params.get('query') === dest ? 128 : 127);
    return params.get('origin') === '127,37'
      ? ok(1000)
      : Response.json({ routes: [{ result_code: 104 }] });
  });
  await assert.rejects(getRoadDistance(origin, dest), hasStatus(422));
});

for (const [name, status, handler] of [
  ['사용 권한', 503, () => new Response('test-only-key', { status: 403 })],
  ['사용량 제한', 429, () => new Response('test-only-key', { status: 429 })],
  ['카카오맵 무료 쿼터 소진', 429, () => Response.json({ code: -10 }, { status: 400 })],
  [
    '시간 초과',
    504,
    () => {
      throw new DOMException(origin, 'TimeoutError');
    },
  ],
  ['잘못된 응답', 502, () => new Response(origin)],
  ['좌표 누락', 502, () => point('')],
]) {
  test(name + ' 오류에 요청 주소와 키가 포함되지 않는다', async (t) => {
    fixture(t, handler);
    await assert.rejects(
      getRoadDistance(origin, dest),
      (e) => hasStatus(status)(e) && !/가상시|test-only-key/.test(e.message),
    );
  });
}

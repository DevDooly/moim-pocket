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
const ok = (distance, toll = 0) => Response.json({
  routes: [{ result_code: 0, summary: { distance, fare: { toll, taxi: 123400 } } }],
});
const empty = () => Response.json({ meta: { total_count: 0 }, documents: [] });
const hasStatus = (code) => (e) => e instanceof RoadError && e.status === code;

test('경차는 두 방향 모두 카카오 6종으로 조회하며 이미 받은 할인액을 다시 할인하지 않는다', async t => {
  const calls = fixture(t, (path, p) => path === '/v1/directions'
    ? ok(35000, p.get('origin') === '127,37' ? 3950 : 4250)
    : point(p.get('query') === dest ? 128 : 127));
  const result = await getRoadDistance(origin, dest, [], 'light');
  assert.equal(result.tollClass, 'light');
  assert.equal(result.outboundToll + result.returnToll, 8200);
  const nav = calls.filter(c => c.url.pathname === '/v1/directions');
  assert.equal(nav.length, 2);
  assert.ok(nav.every(c => c.url.searchParams.get('car_type') === '6' &&
    c.url.searchParams.get('summary') === 'true'));
});

function detailed(toll, steps) {
  const roads = steps.map(([, , name]) => ({ name }));
  const guides = steps.map(([type, name], i) => ({ type, name, x: 127 + i / 10, y: 37, road_index: i }));
  return Response.json({ routes: [{ result_code: 0, summary: { distance: 31000, fare: { toll } },
    sections: [{ roads, guides }] }] });
}
const start = [100, '출발지', '시청로'], end = [101, '목적지', '정산로'];
const local = [84, '도시TG', '도시고속화도로'], express = [84, '서울TG', '경부고속도로'];

test('전기차는 일반 도심 유료도로와 고속도로 요금을 분리하고 안내·좌표를 반환하지 않는다', async t => {
  const calls = fixture(t, (path, p) => {
    if (path !== '/v1/directions') return point(p.get('query') === dest ? 128 : 127);
    return p.get('origin') === '127,37' ? detailed(800, [start, local, end])
      : detailed(6400, [start, express, end]);
  });
  const result = await getRoadDistance(origin, dest, [], 'eco');
  assert.deepEqual(result, { tollClass: 'eco', outboundMeters: 31000, returnMeters: 31000,
    outboundToll: 800, returnToll: 6400, outboundExpressway: 0, returnExpressway: 6400 });
  assert.equal(calls.length, 4);
});

test('혼합 경로는 요금소가 일치하는 경우에만 분리하며 조회 실패나 우회 시 원 요금과 거리를 보존한다', async t => {
  let answer;
  const calls = fixture(t, (path, p) => {
    if (path !== '/v1/directions') return point(p.get('query') === dest ? 128 : 127);
    if (p.get('origin') === '128,37') return ok(12000, 0);
    if (p.get('destination') === '128,37') return detailed(7900, [start, local, [10, 'IC', '경부고속도로'], express, end]);
    return answer();
  });
  for (const [reply, expected] of [
    [() => detailed(800, [start, local, end]), 7100],
    [() => detailed(800, [start, [84, '다른TG', '시내도로'], end]), null],
    [() => detailed(8100, [start, local, end]), null],
    [() => new Response('', { status: 429 }), null],
  ]) {
    answer = reply;
    const result = await getRoadDistance(origin, dest, [], 'eco');
    assert.equal(result.outboundExpressway, expected);
    assert.equal(result.returnExpressway, 0);
    assert.equal(result.outboundToll, 7900);
    assert.equal(result.outboundMeters, 31000);
  }
  assert.equal(calls.length, 20);
});

test('요금소 안내가 없을 때 같은 고속도로 구간인지 확인한 뒤 무료와 미조회를 구분한다', async t => {
  const entry = [10, '신월IC', '경인고속도로'], exit = [9, '송내IC', '수도권제1순환고속도로'];
  let check;
  const calls = fixture(t, (path, p) => {
    if (path !== '/v1/directions') return point(p.get('query') === dest ? 128 : 127);
    if (p.get('origin') === '128,37') return detailed(2700, [start, [29, '', '신월여의지하도로'], end]);
    if (p.get('origin') === '127,37') return detailed(2700, [
      start, [29, '', '신월여의지하도로'], [42, '신월IC', '국회대로'], entry, exit, end,
    ]);
    return check();
  });
  for (const [reply, amount] of [
    [() => detailed(0, [start, entry, exit, end]), 0],
    [() => detailed(800, [start, entry, exit, end]), 800],
    [() => detailed(800, [start, entry, end]), null],
    [() => detailed(3200, [start, entry, exit, end]), null],
  ]) {
    check = reply;
    const route = await getRoadDistance(origin, dest, [], 'eco');
    assert.equal(route.outboundExpressway, amount);
    assert.equal(route.returnExpressway, 0);
  }
  assert.equal(calls.length, 20);
});

test('두 방향의 경유 순서, 거리와 통행료를 같은 길찾기 응답에서 각각 읽는다', async (t) => {
  const calls = fixture(t, (path, params) => {
    if (path === '/v1/directions') return params.get('origin') === '127,37' ? ok(17024, 7900) : ok(18082, 8500);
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
  assert.deepEqual(result, { outboundMeters: 17024, returnMeters: 18082, outboundToll: 7900, returnToll: 8500 });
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
  const route = await getRoadDistance('가상시 일동 25-1 107동 1401호 (아파트)', dest);
  assert.equal(route.outboundToll, 0);
  assert.equal(route.returnToll, 0);
  assert.equal(calls[0].url.searchParams.get('query'), '가상시 일동 25-1');
  assert.ok(calls.every((c) => !c.url.searchParams.has('waypoints')));
});

test('누락·비정상 통행료를 무료로 간주하지 않고 반대 방향 요금과 거리를 유지한다', async t => {
  let fare;
  fixture(t, (path, params) => {
    if (path !== '/v1/directions') return point(params.get('query') === dest ? 128 : 127);
    return params.get('origin') === '127,37' ? ok(15100, 3500) :
      Response.json({ routes: [{ result_code: 0, summary: { distance: 12300, fare } }] });
  });
  for (fare of [undefined, null, { taxi: 9000 }, { toll: -1 }, { toll: '0' }, { toll: 23.5 }]) {
    assert.deepEqual(await getRoadDistance(origin, dest), {
      outboundMeters: 15100, returnMeters: 12300, outboundToll: 3500, returnToll: null,
    });
  }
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

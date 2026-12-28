import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AddressSearchError, searchAddresses } from '../src/lib/address-search.ts';

function stub(t, handler) {
  const old = process.env.KAKAO_REST_API_KEY;
  process.env.KAKAO_REST_API_KEY = 'example-key';
  t.after(() => {
    if (old === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = old;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (raw, init) => {
    const url = new URL(raw);
    assert.equal(url.origin, 'https://dapi.kakao.com');
    assert.equal(init.headers.Authorization, 'KakaoAK example-key');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    calls.push([url.pathname, Object.fromEntries(url.searchParams)]);
    return handler(calls.length);
  });
  return calls;
}

const response = (documents, is_end = true) => Response.json({ meta: { is_end }, documents });
const road = '가상시 모임로123번길 1-2';
const lot = '가상시 여행동 20';
const doc = {
  address_type: 'REGION_ADDR', address_name: lot,
  address: { address_name: lot },
  road_address: { address_name: road, building_name: '모임타워', zone_no: '01234' },
  x: '127.1234', y: '37', phone: 'private',
};

test('도로명을 우선하고 검색용으로 불필요한 동·호수와 카카오 응답의 좌표·연락처는 제외한다', async t => {
  const calls = stub(t, () => response([doc, doc, { address_type: 'REGION', address_name: '가상시' }], false));
  const result = await searchAddresses({ query: ' [01234] ' + road + ', 101동 204호 ' });
  assert.deepEqual(result, { hasMore: true, results: [
    { address: road, road, lot, building: '모임타워', postcode: '01234' },
  ] });
  assert.deepEqual(calls, [['/v2/local/search/address.json', { query: road, page: '1', size: '10' }]]);
});

test('도로명이 없는 지번과 지하 건물 주소도 선택할 수 있다', async t => {
  const underground = '가상시 왕복로 지하 100';
  const mountain = '가상군 여행리 산 10-2';
  stub(t, () => response([
    { address_type: 'REGION_ADDR', address_name: mountain, road_address: null },
    { address_type: 'ROAD_ADDR', address_name: underground, address: null },
  ]));
  const result = await searchAddresses({ query: mountain });
  assert.deepEqual(result.results.map(r => [r.address, r.road, r.lot]), [
    [mountain, '', mountain], [underground, underground, ''],
  ]);
});

test('주소 검색에 정확한 번지가 없으면 건물명을 검색하고 같은 페이지의 중복과 광역 주소를 걸러낸다', async t => {
  const building = '가상아파트';
  const place = { address_name: lot, road_address_name: road, place_name: building, place_url: 'private' };
  const calls = stub(t, i => i === 1 ? response([{ address_type: 'ROAD', address_name: '가상로' }]) :
    response([place, { ...place, place_name: '다른 상호' }, { address_name: '가상시', place_name: '가상시' }], false));
  assert.deepEqual(await searchAddresses({ query: building + ' 102동 1002호', page: 2 }), {
    hasMore: true, results: [{ address: road, road, lot, building, postcode: '' }],
  });
  assert.deepEqual(calls, [
    ['/v2/local/search/address.json', { query: building, page: '1', size: '10' }],
    ['/v2/local/search/keyword.json', { query: building, page: '2', size: '10' }],
  ]);
});

test('추천지는 장소명으로 바로 조회하고 동명 음식점을 제외한다', async t => {
  const calls = stub(t, () => response([
    { address_name: lot, place_name: '가상산', category_group_code: 'FD6' },
    { address_name: road, place_name: '가상산', category_group_code: 'AT4' },
  ]));
  const data = await searchAddresses({ query: '가상시 가상산', purpose: 'attraction' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/v2/local/search/keyword.json');
  assert.equal(data.results.length, 1);
  assert.equal(data.results[0].address, road);
  assert.equal(data.results[0].attraction, true);
});

test('다음 주소 페이지가 비어도 다른 곳의 키워드 검색으로 넘어가지 않는다', async t => {
  const calls = stub(t, i => i === 1 ? response([doc], false) : response([]));
  assert.deepEqual(await searchAddresses({ query: '모임로', page: 2 }), { results: [], hasMore: false });
  assert.ok(calls.every(([path]) => path.endsWith('/address.json')));
  assert.equal(calls[1][1].page, '2');
});

test('빈 결과, 잘못된 요청, 키 미설정은 서로 다르게 처리한다', async t => {
  const calls = stub(t, () => response([]));
  for (const body of [null, {}, { query: ' ' }, { query: '가'.repeat(101) }, { query: '가상', memberId: 'other' },
    ...[0, 46, -1, 1.5, '2'].map(page => ({ query: '가상', page }))]) {
    await assert.rejects(searchAddresses(body), { status: 400 });
  }
  assert.deepEqual(await searchAddresses({ query: '없는주소' }), { results: [], hasMore: false });
  delete process.env.KAKAO_REST_API_KEY;
  await assert.rejects(searchAddresses({ query: '가상시' }), { status: 503 });
  assert.equal(calls.length, 2);
});

for (const [label, status, handler] of [
  ['권한', 503, () => new Response('example-key', { status: 403 })],
  ['요청 제한', 429, () => new Response(road, { status: 429 })],
  ['일일 한도', 429, () => Response.json({ code: -10, message: road }, { status: 400 })],
  ['시간 초과', 504, () => { throw new DOMException(road, 'TimeoutError'); }],
  ['응답 누락', 502, () => Response.json({ query: road })],
  ['서버 장애', 502, () => { throw new Error('example-key ' + road); }],
]) {
  test(label + ' 오류에 주소나 키를 노출하지 않는다', async t => {
    stub(t, handler);
    await assert.rejects(searchAddresses({ query: road }), e => e instanceof AddressSearchError &&
      e.status === status && !e.message.includes('example-key') && !e.message.includes(road));
  });
}

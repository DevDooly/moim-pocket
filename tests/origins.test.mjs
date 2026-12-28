import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originRequest, recommendationOrigins } from '../src/lib/recommendation-origin.ts';

const member = (id, address, region = '') => ({ id, contact: { address, region } });
const permitted = () => true;
function mockKakao(t, handler) {
  const old = process.env.KAKAO_REST_API_KEY;
  process.env.KAKAO_REST_API_KEY = 'unit-test-key';
  t.after(() => {
    if (old === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = old;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (raw, init) => {
    const url = new URL(raw);
    const query = url.searchParams.get('query');
    calls.push({ query, init, url });
    return handler(query, calls.length);
  });
  return calls;
}

function point(province = '경기', district = '광주시', props = {}) {
  return {
    x: '127.23568', y: '37.12345',
    address: { region_1depth_name: province, region_2depth_name: district, region_3depth_name: '가상동' },
    address_name: '비공개주소', ...props,
  };
}
const response = (...documents) => Response.json({ meta: { total_count: documents.length }, documents });

test('회원 ID만 1~20개 허용하고 주소 직접 지정이나 중복 요청을 거절한다', () => {
  const memberIds = Array.from({ length: 20 }, (_, i) => 'm' + i);
  assert(originRequest.safeParse({ memberIds }).success);
  for (const invalid of [[], [' '], ['a', 'a'], ['a', ' a '], [null], [...memberIds, 'more']])
    assert(!originRequest.safeParse({ memberIds: invalid }).success);
  assert(!originRequest.safeParse({ memberIds, address: '다른 주소' }).success);
});

test('등록 주소만 사용하고 동일 건물은 한 번만 조회하되 인원수는 유지한다', async t => {
  const calls = mockKakao(t, () => response(point()));
  const road = '경기 광주시 가상로12번길 1-2';
  const results = await recommendationOrigins([
    member('a', '(12345) ' + road + ', 105동 202호'),
    member('b', road + ' 103동 904호'),
    member('c', road + '(가상동) 701호', '수원'),
    member('d', ''), { id: 'e', contact: null }, member('f', '아파트 101동 202호'),
  ], permitted);
  assert.equal(calls.length, 1);
  const { query, init, url } = calls[0];
  assert(query === road);
  assert(url.host === 'dapi.kakao.com' && url.pathname.endsWith('/address.json'));
  assert(url.searchParams.get('analyze_type') === 'exact');
  assert(init.headers.Authorization === 'KakaoAK unit-test-key');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.redirect, 'error');
  assert(init.signal instanceof AbortSignal);
  assert.equal(results.length, 2);
  assert.deepEqual(results.map(r => r.memberId), ['a', 'b']);
  for (const item of results) {
    assert.deepEqual(Object.keys(item).sort(), ['label', 'lat', 'lng', 'memberId']);
    assert(item.label === '경기 광주' && item.lat === 37.12 && item.lng === 127.24);
  }
});

test('지번과 행정구역을 구분해 전송하고 시군구 하위 주소를 라벨에 포함하지 않는다', async t => {
  const calls = mockKakao(t, (_, i) => response([
    point('충청북도', '음성군'),
    point('충북', '음성군'),
    point('서울특별시', '중구'),
    point('세종특별자치시', ''),
    point('경기도', '성남시 분당구'),
  ][i - 1]));
  const results = await recommendationOrigins([
    member('a', '충북 음성군 금왕읍 가상리 산 2-3 204호'),
    member('b', '충북음성군 가상아파트 203동 201호'),
    member('c', '서울 중구 가상대로 지하 110 (가상동)'),
    member('d', '세종특별자치시 나성동 가상빌라 101동'),
    member('e', '경기도 성남시 분당구 가상타워 903호'),
  ], permitted);
  assert.deepEqual(calls.map(c => c.query), [
    '충북 음성군 금왕읍 가상리 산 2-3', '충북 음성군', '서울 중구 가상대로 지하 110',
    '세종특별자치시', '경기도 성남시 분당구',
  ]);
  assert.deepEqual(results.map(r => r.label), ['충북 음성군', '충북 음성군', '서울 중구', '세종', '경기 성남시 분당구']);
});

test('목록에 없는 시도 명칭도 유효한 단일 좌표와 시군구가 있으면 추천에 포함한다', async t => {
  mockKakao(t, (_, i) => response(point(i === 1 ? '새가상특별시' : '잘못된 표시 101동', '중구')));
  const results = await recommendationOrigins([
    member('a', '새가상특별시 중구 예시로 1'),
    member('b', '가상시 중구 예시길 2'),
  ], permitted);
  assert.deepEqual(results.map(r => r.label), ['새가상특별시 중구', '중구']);
});

const rows = Array.from({ length: 20 }, (_, i) => member('m' + i, '서울 중구 가상로 ' + (i + 1)));
test('개별 오류와 모호한 주소를 제외하고 성공한 회원은 계속 반환한다', async t => {
  mockKakao(t, (_, i) => {
    switch (i) {
      case 1: return response(point(), point());
      case 2: return response();
      case 3: return response(point('경기', '광주시 개인아파트 101동'));
      case 4: return response(point('경기', '성남시', { x: 'invalid' }));
      case 5: return response(point('경기', '성남시', { y: '0' }));
      case 6: throw new DOMException('민감한 응답', 'TimeoutError');
      case 7: return new Response('invalid');
      case 8: return new Response('private', { status: 503 });
      default: return response(point());
    }
  });
  const results = await recommendationOrigins(rows.slice(0, 9), permitted);
  assert.deepEqual(results.map(r => r.memberId), ['m8']);
});

test('동시 요청은 4건 이하이며 세션이나 예산이 소진되면 추가 조회를 중단한다', async t => {
  let active = 0, peak = 0;
  const calls = mockKakao(t, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return response(point());
  });
  const results = await recommendationOrigins(rows, () => calls.length < 7);
  assert(peak <= 4);
  assert.equal(calls.length, 7);
  assert.equal(results.length, 7);
});

test('키가 없거나 요청 한도 초과 시 추가 요청을 보내지 않는다', async t => {
  const calls = mockKakao(t, () => new Response(null, { status: 429 }));
  assert.deepEqual(await recommendationOrigins(rows, permitted), []);
  assert(calls.length <= 4);
  const count = calls.length;
  delete process.env.KAKAO_REST_API_KEY;
  assert.deepEqual(await recommendationOrigins(rows, permitted), []);
  assert.equal(calls.length, count);
});

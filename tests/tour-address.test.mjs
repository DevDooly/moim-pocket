import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressFilledMessage, lookupTour, searchDestination } from '../src/lib/destination-address.ts';

const choice = {
  id: '120001', city: '강원 춘천시', spot: '가상 공원',
  address: '강원특별자치도 춘천시 가상로 7 (가상동)', lat: 37.88, lng: 127.72,
};
const candidate = { building: '가상공원', address: '강원 춘천시 가상로 7', attraction: true };

test('투표 결과는 전체 관광지 이름으로만 조회하고 카카오맵은 같은 주소와 명소명만 자동 선택한다', async t => {
  const signal = new AbortController().signal;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.method, JSON.parse(init.body)]);
    if (url === '/api/recommend/tour') return Response.json({ place: choice });
    return Response.json({ results: [
      { ...candidate, address: '강원 춘천시 가상로 71' },
      { ...candidate, building: '가상공원 주차장' },
      candidate,
    ] });
  });
  const winner = await lookupTour('강원 춘천시 가상 공원', signal);
  assert.deepEqual(winner, choice);
  const found = await searchDestination({ ...winner, average: 4, max: 6 }, signal);
  assert.equal(found.address, candidate.address);
  assert.match(addressFilledMessage(choice.spot, found.source), /카카오맵/);
  assert.deepEqual(calls, [
    ['/api/recommend/tour', 'POST', { place: '강원 춘천시 가상 공원' }],
    ['/api/profile/address', 'POST', { query: '강원 춘천시 가상 공원', purpose: 'attraction', page: 1 }],
  ]);
});

test('지번이 일치하면 카카오맵 도로명을 사용하고 동명 장소가 여럿이면 관광공사 주소를 유지한다', async t => {
  const signal = new AbortController().signal;
  const entry = { ...choice, city: '경남 거제시', address: '경상남도 거제시 가상리 산 12' };
  const place = { ...candidate, lot: '경남 거제시 가상리 산 12', address: '경남 거제시 가상로 9' };
  const results = [place];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results }));
  assert.equal((await searchDestination(entry, signal)).address, place.address);
  results.push({ ...place, address: '경남 거제시 가상로 19' });
  const ambiguous = await searchDestination(entry, signal);
  assert.equal(ambiguous.address, entry.address);
  assert.match(addressFilledMessage(entry.spot, ambiguous.source), /한국관광공사/);
});

test('검색 실패나 잘못된 명소가 반환되어도 등록된 주소를 사용하며 취소된 요청은 무시한다', async t => {
  const controller = new AbortController();
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [
    { ...candidate, address: '강원 춘천시 가상로 7-1' },
    { ...candidate, address: '강원 원주시 가상로 7' },
    { ...candidate, building: '가상공원 카페' },
  ] }));
  const fallback = { address: choice.address, candidates: [], source: 'tour' };
  assert.deepEqual(await searchDestination(choice, controller.signal), fallback);
  mock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  assert.deepEqual(await searchDestination(choice, controller.signal), fallback);
  controller.abort();
  await assert.rejects(searchDestination(choice, controller.signal));
});

test('임의 투표 항목은 관광지 조회를 건너뛰고 다른 지역 결과를 재사용하지 않는다', async t => {
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ place: choice }));
  assert.equal(await lookupTour('우리 동네 공원', signal), undefined);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal(await lookupTour('경기 가평군 가상 공원', signal), undefined);
  assert.equal(mock.mock.callCount(), 1);
});

test('기존 전남 서구 투표와 광주 서구 카카오맵 주소를 같은 관광지로 연결한다', async t => {
  const signal = new AbortController().signal;
  const entry = { ...choice, city: '광주 서구', address: '전남광주통합특별시 서구 가상로 7' };
  const address = '광주 서구 가상로 7';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === '/api/recommend/tour') {
      assert.equal(JSON.parse(init.body).place, '광주 서구 가상 공원');
      return Response.json({ place: entry });
    }
    return Response.json({ results: [{ ...candidate, address }] });
  });
  const winner = await lookupTour('전남 서구 가상 공원', signal);
  assert.deepEqual(winner, entry);
  assert.equal((await searchDestination(winner, signal)).address, address);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchDestination, searchDestination } from '../src/lib/destination-address.ts';

const choice = { city: '가평', spot: '자라섬' };
const result = (building, address = '경기 가평군 가상로 1') => ({ building, address });
const none = { address: '', candidates: [] };

test('주차장과 축제보다 지역과 이름이 일치하는 명소를 우선한다', () => {
  const park = result('가평 자라섬', '경기도 가평군 가상로 20');
  const other = [
    result('자라섬', '서울 중구 가상로 1'),
    result('자라섬 공영주차장'), result('자라섬 국제 재즈 페스티벌'), result('자라섬 꽃축제'),
    result('자라섬 정류장'), result('가평 카페 자라섬'), result('자라섬', ''), null,
  ];
  assert.deepEqual(matchDestination(choice, other), none);
  assert.deepEqual(matchDestination(choice, [...other, park]), { address: park.address, candidates: [] });
});

test('약칭과 띄어쓰기, 지역 접두사, 행정구역 이름을 처리한다', () => {
  for (const [city, spot, name, address] of [
    ['부산', '광안리', '광안리 해수욕장', '부산광역시 수영구 가상로 3'],
    ['전주', '한옥마을', '전주한옥마을', '전북특별자치도 전주시 가상로 2'],
    ['파주', '헤이리 예술마을', '헤이리예술마을', '경기 파주시 가상로 3'],
    ['경주', '황리단길', '경주시 황리단길', '경북 경주시 가상로 4'],
    ['포항', '영일대', '영일대해수욕장', '경북 포항시 북구 가상동 5'],
    ['통영', '동피랑', '동피랑 벽화마을', '경남 통영시 가상동 4'],
    ['서울', '북촌 한옥마을', '북촌한옥마을', '서울 종로구 가상로 4'],
  ]) {
    assert.equal(matchDestination({ city, spot }, [result(name, address)]).address, address);
  }
});

test('서귀포와 제주시, 광주광역시와 경기 광주시를 구분한다', () => {
  const jeju = { city: '제주', spot: '용두암' };
  const one = result('용두암', '제주특별자치도 제주시 가상동 1');
  const two = result('용두암', '제주특별자치도 서귀포시 가상동 1');
  assert.equal(matchDestination(jeju, [two, one]).address, one.address);
  assert.deepEqual(matchDestination({ city: '광주', spot: '가상공원' }, [
    result('가상공원', '경기 광주시 가상동 1'),
  ]), none);
});

test('동명 장소가 여러 곳이거나 부분 일치만 있으면 중복 없는 수동 선택 목록을 제공한다', () => {
  const one = result('자라섬');
  const two = result('자라섬', '경기 가평군 가상로 2');
  const gate = result('자라섬 서문', '경기 가평군 가상로 5');
  assert.deepEqual(matchDestination(choice, [gate, one, one, two]), { address: '', candidates: [one, two, gate] });
  assert.deepEqual(matchDestination(choice, [gate]), { address: '', candidates: [gate] });
  assert.deepEqual(matchDestination(choice, [gate, one]), { address: one.address, candidates: [] });
});

test('회원·거리 정보 없이 도시와 명소만 기존 주소 검색에 POST한다', async t => {
  const controller = new AbortController();
  const park = result('자라섬');
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/profile/address');
    assert.equal(init.method, 'POST');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.signal, controller.signal);
    assert.deepEqual(JSON.parse(init.body), { query: '가평 자라섬', page: 1, purpose: 'attraction' });
    return Response.json({ results: [park] });
  });
  const found = await searchDestination({ ...choice, average: 67, max: 80 }, controller.signal);
  assert.equal(found.address, park.address);
});

test('이름이 같은 도서관과 전망대 중 관광지 분류를 우선한다', () => {
  const library = result('바람의언덕', '경남 거제시 가상로 12');
  const viewpoint = { ...result('바람의언덕', '경남 거제시 가상리 산 14-47'), attraction: true };
  const selected = matchDestination({ city: '거제', spot: '바람의 언덕' }, [library, viewpoint]);
  assert.equal(selected.address, viewpoint.address);
});

test('번지가 없는 명소에 한해 지정된 매표소와 공영주차장을 도착 지점으로 사용한다', () => {
  for (const [city, spot, building, address] of [
    ['서귀포', '정방폭포', '정방폭포 매표소', '제주 서귀포시 가상로 1'],
    ['제주', '용두암', '용두암공영주차장', '제주 제주시 가상로 2'],
  ]) {
    assert.equal(matchDestination({ city, spot }, [result(building, address)]).address, address);
  }
});

test('오류 응답을 자동 입력하거나 원본 오류를 노출하지 않는다', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: '원본 오류' }, { status: 429 }));
  await assert.rejects(searchDestination(choice, new AbortController().signal), { message: '주소 조회 실패' });
});

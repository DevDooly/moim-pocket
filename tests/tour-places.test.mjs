import { test } from 'node:test';
import assert from 'node:assert/strict';
import { districtKey, groupTour, suggestTour, randomTour, nationalTour, region } from '../src/lib/places.ts';

const place = (id, lat, lng, city = '강원 춘천시', spot = '명소 ' + id) => ({
  id: String(id), city, spot, lat, lng, address: city + ' 테스트로 ' + id,
});
const ids = places => places.map(p => p.id);
const nationwide = Array.from({ length: 30 }, (_, i) => place(i, 37.8 - i / 10, 127.7, '강원 가상' + i + '시'));
const origin = { lat: 37.8, lng: 127.7, label: '출발지' };

test('가까운 여행지는 도시 대표점이 아닌 각 관광지의 좌표로 계산하며 10km 안쪽도 포함한다', () => {
  const places = [place(1, 37.809, 127.7), place(2, 37.8088, 127.7), place(3, 38.8, 127.7)];
  const ranked = suggestTour(places, [origin], []);
  assert.deepEqual(ids(ranked), ['2', '1', '3']);
  assert.deepEqual(ranked.map(p => p.average), [1, 1, 111.2]);
  assert.ok(ranked.every(p => p.max === p.average));
  assert.deepEqual(ranked[0], { ...places[1], average: 1, max: 1 });
  assert.deepEqual(ids(suggestTour([...nationwide].reverse(), [origin], [])), ['0', '1', '2', '3', '4', '5']);
});

test('여러 출발지의 평균 거리를 먼저 비교하고 평균이 같으면 최장 거리가 짧은 곳을 추천한다', () => {
  const origins = [36, 36, 39].map(lat => ({ lat, lng: 127, label: '출발지' }));
  const nearby = [place(1, 36, 127, '충남 금산군'), place(2, 37, 127, '경기 평택시')];
  assert.deepEqual(ids(suggestTour(nearby, origins, [])), ['1', '2']);
  assert.deepEqual(groupTour(nearby, origins, []), suggestTour(nearby, origins, []));
  const tied = suggestTour(nearby, origins.slice(1), []);
  assert.deepEqual(ids(tied), ['2', '1']);
  assert.deepEqual(groupTour(nearby, origins.slice(1), []), tied);
  assert.equal(tied[0].average, tied[1].average);
  assert.ok(tied[0].max < tied[1].max);
});

test('출발 지역, 도로명 주소 및 직접 지정한 좌표를 반영하고 위치를 알 수 없을 때 거리를 표시하지 않는다', () => {
  const places = [place(1, 35.16, 126.85, '광주 서구'), place(2, 37.43, 127.26, '경기 광주시')];
  assert.equal(suggestTour(places, ['광주'], [])[0].id, '1');
  assert.equal(suggestTour(places, ['경기도 광주시'], [])[0].id, '2');
  assert.deepEqual(suggestTour(places, ['없는 지역', { ...origin, lat: Infinity }], []), []);
  assert.deepEqual(suggestTour(places, [], []), []);
  const spread = nationalTour(nationwide, []);
  assert.equal(spread.length, 6);
  assert.equal(new Set(ids(spread)).size, 6);
  assert.ok(ids(spread).includes('29'));
  assert.ok(spread.every(p => !('average' in p || 'max' in p)));
  assert.deepEqual(nationalTour(places, []), places);
});

test('전남광주 통합 주소는 광주 5개 구와 전남 시군을 구분하고 경기 광주시와 섞이지 않는다', () => {
  for (const prefix of ['전남광주통합특별시', '전남광주', '전남']) {
    for (const district of ['광산구', '동구', '북구', '남구', '서구']) {
      assert.equal(region('(12345) ' + prefix + ' ' + district + ' 테스트로 1'), '광주');
    }
    assert.equal(region(prefix + ' 여수시 테스트로 2'), '여수');
    assert.equal(region(prefix + ' 담양군 테스트로 3'), '담양');
  }
  assert.equal(region('경기도 광주시 테스트로 4'), '경기 광주');
  assert.equal(region('광주광역시 서구 테스트로 1'), '광주');
});

test('광주·전남의 기존 명소와 통합 주소가 같은 방문지로 처리된다', () => {
  const gwangju = {
    ...place(1, 35.16, 126.85, '광주 서구', '테스트 공원'),
    address: '전남광주통합특별시 서구 테스트로 1',
  };
  const gyeonggi = place(2, 37.43, 127.26, '경기 광주시', '테스트 공원');
  const yeosu = {
    ...place(3, 34.76, 127.66, '전남 여수시', '테스트 공원'),
    address: '전남광주 여수시 테스트로 3',
  };
  for (const prefix of ['전남광주통합특별시', '전남광주', '광주', '광주광역시', '전남']) {
    const history = [prefix + ' 서구 테스트 공원', '전남광주통합특별시 여수시 테스트 공원'];
    assert.deepEqual(ids(randomTour([gwangju, gyeonggi, yeosu], history)), ['2']);
    const addresses = [prefix + ' 서구 테스트로 1', '전라남도 여수시 테스트로 3'];
    assert.deepEqual(ids(nationalTour([gwangju, gyeonggi, yeosu], addresses)), ['2']);
  }
  assert.deepEqual(ids(randomTour([{ ...gwangju, city: '전남 서구' }, gyeonggi], ['광주 서구 테스트 공원'])), ['2']);
  assert.deepEqual(ids(randomTour([gwangju, gyeonggi], ['광주 테스트 공원'])), ['2']);
  assert.deepEqual(ids(randomTour([gwangju, gyeonggi], ['경기 광주 테스트 공원'])), ['1']);
});

test('이전 명소와 주소는 모든 추천 방식에서 제외하되 같은 도시의 다른 명소를 유지한다', () => {
  const places = [
    place(1, 37.84, 127.72, '강원 춘천시', '의암호'),
    place(2, 37.86, 127.71, '강원 춘천시', '호수 공원'),
    place(3, 37.80, 127.74, '강원 춘천시', '정원'),
    place(4, 37.64, 126.55, '인천 강화군', '호수 공원'),
    place(5, 37.78, 127.74, '강원 춘천시', '산책로'),
    place(6, 37.46, 126.71, '인천 중구', '월미도'),
  ];
  const history = ['춘천 의암호', '강원 춘천시 호수 공원', '강원특별자치도 춘천시 테스트로 3', '월미도', ''];
  for (const result of [suggestTour(places, [origin], history), groupTour(places, [origin], history),
    randomTour(places, history), nationalTour(places, history)]) {
    assert.deepEqual(ids(result).sort(), ['4', '5']);
  }
  assert.deepEqual(ids(randomTour(places, ['강원도 춘천시', '강화군', '인천 중구'])), []);
});

test('광역시의 구, 도의 시·군, 세종 및 불완전한 지역명을 일관되게 구분한다', () => {
  const key = city => districtKey({ city });
  assert.equal(key('서울특별시 종로구'), '서울 종로구');
  assert.notEqual(key('서울 종로구'), key('서울 중구'));
  assert.notEqual(key('서울 중구'), key('부산 중구'));
  assert.equal(key('경기도 수원시 권선구'), key('경기 수원시 팔달구'));
  assert.notEqual(key('경기 가평군'), key('경기 양평군'));
  assert.equal(key('전남광주통합특별시 서구'), key('광주 서구'));
  assert.equal(key('세종특별자치시 조치원읍'), key('세종'));
  assert.equal(key('세종시'), key('세종'));
  assert.equal(key('충청북도'), key('충북'));
  assert.equal(key('경기 테스트로'), key('경기'));
});

test('모임 거리는 가까운 지역을 우선 추첨하고 거리순으로 표시하며 이전 후보를 가능한 한 피한다', () => {
  const pool = [...nationwide].reverse();
  const first = groupTour(pool, [origin], [], [], () => 0);
  const varied = groupTour(pool, [origin], [], [], () => 0.99999);
  assert.deepEqual(ids(first), ['0', '1', '2', '3', '4', '5']);
  assert.deepEqual(ids(varied), ['6', '7', '8', '9', '10', '11']);
  assert.deepEqual(groupTour(pool, [origin], [], ids(first), () => 0), varied);
  let draw = 0;
  const biased = groupTour(pool, [origin], [], [], () => draw++ === 0 ? 0.5 : 0.99999);
  assert.equal(biased[0].id, '3');
  assert.ok(biased.every((p, index) => !index || biased[index - 1].average <= p.average));
  assert.deepEqual(groupTour(pool, [], []), []);
  assert.deepEqual(groupTour(pool, ['없는 지역'], []), []);
});

test('같은 지역의 가까운 명소는 다시 추첨하고 먼 명소와 직전 후보는 우선순위를 낮춘다', () => {
  const places = [
    { ...place(1, 37.8, 127.7), theme: '자연' },
    { ...place(2, 37.82, 127.7), theme: '자연' },
    { ...place(3, 38.1, 127.7), theme: '자연' },
  ];
  const first = groupTour(places, [origin], [], [], () => 0);
  assert.deepEqual(ids(first), ['1']);
  assert.equal(first[0].theme, '자연');
  assert.deepEqual(ids(groupTour(places, [origin], [], [], () => 0.99)), ['2']);
  assert.deepEqual(ids(groupTour(places, [origin], [], ['1'], () => 0)), ['2']);
  assert.deepEqual(ids(groupTour(places, [origin], ['명소 1', '명소 2'], ['3'])), ['3']);
  assert.deepEqual(ids(suggestTour(places, [origin], [])), ['1', '2', '3']);
});

test('필터로 후보가 좁아져도 같은 지역의 명소를 여러 번 넣지 않는다', () => {
  const places = [
    place(1, 37.3, 127, '경기 수원시 권선구'), place(2, 37.31, 127, '경기도 수원시 팔달구'),
    place(3, 37.5, 126.9, '서울 중구'), place(4, 37.5, 126.9, '서울 중구'),
    place(5, 37.5, 126.9, '서울 종로구'),
  ];
  for (const result of [groupTour(places, [origin], [], ['1', '3', '5']), randomTour(places, [], ['1', '3', '5'])]) {
    assert.deepEqual(ids(result).sort(), ['2', '4', '5']);
  }
  for (const result of [nationalTour(places, []), randomTour(places, []), groupTour(places, [origin], [])]) {
    assert.equal(result.length, 3);
    assert.equal(new Set(result.map(districtKey)).size, 3);
  }
  assert.equal(nationalTour(places.slice(0, 2), []).length, 1);
  assert.equal(randomTour(places.slice(0, 2), []).length, 1);
});

test('전체 목록 끝까지 추첨할 수 있고 재추첨 시 가능한 한 직전 후보를 배제한다', t => {
  const random = t.mock.method(Math, 'random', () => 0.9999999);
  const first = randomTour(nationwide, []);
  assert.deepEqual(ids(first), ['29', '28', '27', '26', '25', '24']);
  const next = randomTour(nationwide, [], ids(first));
  assert.equal(new Set(ids([...first, ...next])).size, 12);
  random.mock.mockImplementation(() => 0);
  const limited = randomTour(nationwide.slice(-8), ['명소 23'], ids(first));
  assert.equal(limited.length, 6);
  assert.equal(limited[0].id, '22');
  assert.ok(!ids(limited).includes('23'));
  assert.deepEqual(ids(nationwide), Array.from({ length: 30 }, (_, i) => String(i)));
});

test('중복 콘텐츠, 같은 투표 문구, 잘못된 좌표를 거르고 빈 목록도 처리한다', () => {
  const pool = [place(1, 37.8, 127.7), place(1, 37.8, 127.9), place(3, 37.8, 127.7, '강원 춘천시', '명소  1'),
    place(4, NaN, 127.7), place(5, 37.8, -199)];
  for (const result of [suggestTour(pool, [origin], []), randomTour(pool, []), nationalTour(pool, [])]) {
    assert.deepEqual(ids(result), ['1']);
  }
  assert.deepEqual(nationalTour([], []), []);
  assert.deepEqual(randomTour([], []), []);
});

test('필터 결과가 한 지역뿐이면 한 곳을 담고 대체 후보가 있는지 표시한다', async () => {
  const { drawTour } = await import('../src/lib/places.ts');
  const one = place(1, 37.8, 127.5, '경기 가평군', '첫 계곡');
  const two = place(2, 37.81, 127.51, '경기 가평군', '다른 계곡');
  assert.deepEqual(drawTour([one, two], [], ['1']), { items: [two], total: 2 });
  assert.deepEqual(drawTour([one, two], ['첫 계곡']), { items: [two], total: 1 });
});

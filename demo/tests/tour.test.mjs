import assert from 'node:assert/strict';
import test from 'node:test';
import { pollAttraction, tourCatalog } from '../overrides/lib/tour-catalog.ts';
import { searchAddresses } from '../overrides/lib/address-search.ts';
import { districtKey, groupTour, randomTour } from '../../src/lib/places.ts';
import { themes, tripArea } from '../../src/lib/tour-themes.ts';

test('데모 추천은 공개 필드와 한국어 테마만 제공하고 지역 중복을 피한다', async () => {
  const { status, places, loaded, total } = await tourCatalog();
  assert.equal(status, 'ready');
  assert.equal(places.length, total);
  assert.equal(total, loaded);
  assert.deepEqual(new Set(places.map(p => p.theme)), new Set(themes));
  for (const place of places) {
    assert.ok(tripArea(place.city));
    assert.deepEqual(Object.keys(place).sort(), ['address', 'city', 'id', 'lat', 'lng', 'spot', 'theme']);
  }
  const group = groupTour(places, ['서울', '인천', '수원', '대전'], []);
  const sea = randomTour(places.filter(p => p.theme === '바다·해변'), []);
  assert.equal(new Set(group.map(districtKey)).size, 6);
  assert.equal(new Set(sea.map(districtKey)).size, 6);
});

test('투표의 관광지명과 지역이 일치하면 공개 주소를 복원한다', async () => {
  const { places } = await tourCatalog();
  const sample = places.find(p => p.city.includes('가평군'));
  const query = sample.city + ' ' + sample.spot;
  assert.equal(await pollAttraction(query), sample);
  assert.equal(await pollAttraction(sample.spot), null);
  const { results } = await searchAddresses({ query, purpose: 'attraction' });
  assert.equal(results[0].address, sample.address);
});

test('데모 예시 주소는 시청 이름과 도로명으로 검색할 수 있다', async () => {
  for (const query of ['서울시청', '세종대로 110']) {
    const { results } = await searchAddresses({ query });
    assert.equal(results[0].address, '서울특별시 중구 세종대로 110');
  }
  const first = await searchAddresses({ query: '강원' });
  const second = await searchAddresses({ query: '강원', page: 2 });
  assert.ok(first.hasMore);
  assert.equal(new Set([...first.results, ...second.results].map(p => p.address)).size, 20);
  await assert.rejects(searchAddresses({ query: '강원', page: 0 }), { status: 400 });
});

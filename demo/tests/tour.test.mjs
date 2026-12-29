import assert from 'node:assert/strict';
import test from 'node:test';
import { pollAttraction, tourCatalog } from '../overrides/lib/offline-tour.ts';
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
});

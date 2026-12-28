import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomSuggestions, regions } from '../src/lib/places.ts';

const cities = (choices) => choices.map(({ city }) => city);

test('국내 랜덤은 출발지 없이 전국 후보에서 중복 없이 여섯 곳을 뽑는다', t => {
  const random = t.mock.method(Math, 'random', () => 0);
  const first = randomSuggestions([]);
  assert.equal(first.length, 6);
  assert.equal(new Set(cities(first)).size, 6);
  for (const item of first) {
    assert(regions.includes(item.city) && item.spot);
    assert.deepEqual(Object.keys(item).sort(), ['city', 'spot']);
  }
  random.mock.mockImplementation(() => 0.999999);
  const last = randomSuggestions([]);
  assert(!cities(last).some(city => cities(first).includes(city)));
});

test('방문한 도시와 명소를 제외하고 다시 뽑을 때는 직전 후보를 피한다', t => {
  t.mock.method(Math, 'random', () => 0);
  const history = ['경기 가평군', '두물머리'];
  const first = randomSuggestions(history);
  const next = randomSuggestions(history, cities(first));
  assert.equal(new Set(cities([...first, ...next])).size, 12);
  assert(![...first, ...next].some(({ city, spot }) => city === '가평' || spot === '두물머리'));
});

test('남은 여행지가 적어도 방문 이력은 제외하고 새 후보를 먼저 보여 준다', () => {
  const history = regions.filter(city => !['가평', '수원', '양평'].includes(city));
  const result = randomSuggestions(history, ['가평', '수원']);
  assert.equal(result[0].city, '양평');
  assert.deepEqual(cities(result).sort(), ['가평', '수원', '양평'].sort());
  assert.deepEqual(randomSuggestions(regions), []);
});

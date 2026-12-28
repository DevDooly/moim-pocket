import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recommendedPlace } from '../src/lib/places.ts';
import { arrivalSpot, matchPollPlace } from '../src/lib/destination-address.ts';

test('이전 여행지 투표의 전체 이름을 복원하고 넓은 관광지는 지정한 도착 지점을 사용한다', () => {
  assert.deepEqual(recommendedPlace(' 가평  자라섬 '), { city: '가평', spot: '자라섬' });
  assert.equal(arrivalSpot(recommendedPlace('춘천 의암호')), '의암호 스카이워크');
  assert.equal(recommendedPlace('자라섬 맛집'), undefined);
});

const palace = { building: '경복궁', address: '서울 종로구 사직로 161' };
const cafe = { building: '경복궁 카페', address: '서울 종로구 가상로 1' };
test('회원이 추가한 명소는 이름과 지역이 일치하는 정확한 결과만 자동 입력한다', () => {
  assert.equal(matchPollPlace('경복궁', [cafe, palace]).address, palace.address);
  assert.equal(matchPollPlace('서울 경복궁', [cafe, palace]).address, palace.address);
  assert.equal(matchPollPlace('부산 경복궁', [cafe, palace]).address, '');
  assert.equal(matchPollPlace(palace.address, [{ ...palace, building: '' }]).address, palace.address);
});

test('동명 여행지가 여럿이거나 장소명이 일부분만 일치하면 총무가 직접 고른다', () => {
  const other = { building: '경복궁', address: '부산 해운대구 가상로 10' };
  const result = matchPollPlace('경복궁', [cafe, palace, other]);
  assert.equal(result.address, '');
  assert.deepEqual(result.candidates, [palace, other]);
  assert.equal(matchPollPlace('경복궁', [cafe]).address, '');
  assert.deepEqual(matchPollPlace('경복궁', []).candidates, []);
});

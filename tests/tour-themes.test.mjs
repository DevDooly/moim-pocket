import { test } from 'node:test';
import assert from 'node:assert/strict';
import { themes, tripArea, tripTheme, recommendationPlace } from '../src/lib/tour-themes.ts';

test('관광공사의 분류와 이름으로 모임에서 즐길 활동을 구분한다', () => {
  const examples = [
    ['NA020900', '광안리해수욕장', '바다·해변'],
    ['NA020500', '자라섬', '계곡·호수'],
    ['NA040700', '아침고요수목원', '숲·정원'],
    ['NA050100', '제주 무지개해안도로', '전망·드라이브'],
    ['EX070200', '여수 해상케이블카', '체험·놀이'],
    ['EX050100', '가곡유황온천&스파', '온천·스파'],
    ['VE040100', '경주 황리단길', '거리·마을'],
    ['HS010100', '창덕궁과 후원 [유네스코 세계유산]', '문화 산책'],
  ];
  assert.deepEqual(examples.map(e => e[2]), themes);
  for (const [category, title, expected] of examples)
    assert.equal(tripTheme(category, title), expected);
});

test('시설이나 기념물 및 어린이 전용 장소는 이름이 유사해도 추천하지 않는다', () => {
  for (const [category, name] of [
    ['VE010100', '강문해변화장실'], ['VE010100', '북촌초등학교'], ['HS020100', '가평 현충탑'],
    ['HS010800', '가평별묘'], ['HS011000', '부산 연산동 고분군'], ['VE030100', '화양근린공원'],
    ['EX060600', '서울교통공사 모란차량사업소'], ['EX050800', '한국의료관광비즈니스센터'],
    ['VE020100', '꿈엔뜰키즈랜드'], ['VE020100', '어린이 어드벤처'], ['EX070100', '유람선 선착장'],
    ['NA020900', '해수욕장 주차장'], ['VE040100', '웨딩의 거리'], ['EX070200', '기범이네국수'],
    ['NA040700', '가상수목원(휴장)'], ['UNKNOWN', '해운대해수욕장'], ['', '수목원'],
  ]) assert.equal(tripTheme(category, name), undefined, name);
});

test('화면에는 한국어 테마와 권역만 제공하고 분류가 불명확하면 제외한다', () => {
  const p = { id: '1', city: '경기 가평군', spot: '아침고요수목원', lat: 37.7, lng: 127.3, address: '경기도 가평군' };
  assert.deepEqual(recommendationPlace({ ...p, category: 'NA040700' }), { ...p, theme: '숲·정원' });
  assert.equal(recommendationPlace(p), undefined);
  assert.equal(recommendationPlace({ ...p, category: 'NA040700', city: '미정' }), undefined);
  assert.deepEqual(['경기 광주시','강원 강릉시','세종','광주 서구','대구 달서구','제주 서귀포시'].map(tripArea),
    ['수도권', '강원', '충청', '전라', '경상', '제주']);
  assert(themes.every(theme => /^[가-힣 ·]+$/.test(theme)));
});

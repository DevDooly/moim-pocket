// Opt-in check. Uses real Kakao requests and only the public demo fixtures.
// Never post profile, event or accounting changes, even on the local preview.
import assert from 'node:assert/strict';

const target = process.argv[2];
assert.ok(target === '--public-demo' || /^\d{1,5}$/.test(target), 'Pass a preview port or --public-demo');
const origin = target === '--public-demo' ? 'https://moim-pocket.devdooly.workers.dev' : 'http://127.0.0.1:' + target;
let cookie = '';
async function api(path, body, status = 200) {
  const r = await fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000),
  });
  const value = await r.json().catch(() => null);
  assert.equal(r.status, status, path + ' ' + r.status + ' ' + (value?.error || ''));
  assert.ok(value);
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return value;
}

try {
  assert.equal((await api('auth')).isGroupVerified, false);
  await api('auth', { action: 'verify_group', pin: '1234' });
  const search = async query => (await api('profile/address', { query })).results;
  const destinations = await search('서울 성동구 뚝섬로 273');
  const destination = destinations.find(r => r.address.includes('뚝섬로 273'))?.address;
  assert.ok(destination, 'road-name address lookup failed');
  const stops = await search('동대문디자인플라자');
  const via = stops.find(r => r.address.includes('을지로 281'))?.address;
  assert.ok(via, 'keyword lookup failed');
  console.log('PASS · 가입 전 도로명과 건물명 주소 검색');
  const memberId = 'demo-admin';
  await api('profile', { action: 'login', memberId: 'demo-member-a', pin: '123456' });
  await api('settlement', undefined, 403);
  assert.equal((await api('auth')).isAdmin, false);
  await api('auth', { action: 'logout_member' });
  await api('profile', { action: 'login', memberId, pin: '9999' });
  const { people, roadsEnabled } = await api('settlement');
  assert.equal(roadsEnabled, true);
  const driver = people.find(p => p.id === memberId);
  assert.ok(driver?.originTag);
  assert.equal(driver.contact?.address === '서울특별시 중구 세종대로 110', true, 'Demo fixture changed. Skip real directions.');
  const { origins } = await api('settlement/origins', { memberIds: [memberId] });
  assert.ok(origins.some(p => p.memberId === memberId && p.label.includes('중구')));
  const route = { memberId, originTag: driver.originTag, destination, waypoints: [] };
  await api('settlement/road', { ...route, originTag: '0'.repeat(64) }, 409);
  const totals = [];
  for (const waypoints of [[], [via]]) {
    const { road } = await api('settlement/road', { ...route, waypoints });
    assert.equal(road.originTag, driver.originTag);
    const { outboundMeters: out, returnMeters: back } = road;
    assert.ok(out > 1000 && back > 1000 && out + back < 100000);
    totals.push(out + back);
    console.log(waypoints.length ? '경유' : '직행', out, '+', back, '=', (out + back) / 1000, 'km');
  }
  assert.notEqual(totals[0], totals[1]);
  const prices = await api('settlement/prices');
  console.log('단가 항목 수', { oil: prices.oil.length, electric: prices.electric.length, lpg: !!prices.lpg });
  const catalog = await api('recommend/tour');
  assert.ok(catalog.places.length);
  console.log('추천 관광지', catalog.places.length);
  console.log('PASS · 접근 권한, 출발지, 왕복 경로, 경유지, 여행지 추천');
} finally {
  if (cookie) await api('auth', { action: 'logout_all' });
}
await api('profile/address', { query: '서울시청' }, 403);

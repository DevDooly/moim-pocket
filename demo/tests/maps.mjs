// Opt-in check. Uses real Kakao requests and only the public demo fixtures.
// Never post profile, event or accounting changes, even on the local preview.
import assert from 'node:assert/strict';
import { drivingCosts, fuelPrice, hydrogenQuote, rider, tollEstimate, tollPlan, withRoad } from '../../src/lib/trip.ts';
import { driverHipass, transportChange } from '../../src/lib/vehicles.ts';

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
  assert.equal(typeof (await api('profile')).contact.hipassRegistered, 'boolean');
  await api('settings/member?id=demo-member-b', undefined, 403);
  await api('settlement?view=schedule', undefined, 403);
  await api('settlement/prices', undefined, 403);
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
    const { outboundMeters: out, returnMeters: back, outboundToll, returnToll } = road;
    assert.ok(out > 1000 && back > 1000 && out + back < 100000);
    assert.ok([outboundToll, returnToll].every(t => Number.isInteger(t) && t >= 0));
    totals.push(out + back);
    console.log(waypoints.length ? '경유' : '직행', out, '+', back, '=', (out + back) / 1000, 'km');
  }
  assert.notEqual(totals[0], totals[1]);
  const demoC = people.find(p => p.id === 'demo-member-c');
  assert.equal(demoC?.contact?.address === '대전광역시 서구 둔산로 100', true, 'Changed demo origin. Skip toll check.');
  const { road: highway } = await api('settlement/road', {
    ...route, memberId: demoC.id, originTag: demoC.originTag,
  });
  const fares = [highway.outboundToll, highway.returnToll];
  assert.ok(fares.every(t => Number.isInteger(t) && t >= 0));
  console.log('대전시청 ↔ 서울숲 통행료', fares[0], '+', fares[1], '=', fares[0] + fares[1], '원');
  const quote = async tollClass => (await api('settlement/road', {
    ...route, memberId: demoC.id, originTag: demoC.originTag, tollClass,
  })).road;
  const light = await quote('light');
  assert.equal(light.tollClass, 'light');
  assert.ok([light.outboundToll, light.returnToll].every(t => Number.isInteger(t) && t >= 0));
  console.log('카카오 경차', light.outboundToll, '+', light.returnToll, '원');
  const eco = await quote('eco');
  assert.equal(eco.tollClass, 'eco');
  for (const [toll, portion] of [[eco.outboundToll, eco.outboundExpressway], [eco.returnToll, eco.returnExpressway]]) {
    assert.ok(Number.isInteger(toll) && Number.isInteger(portion) && portion >= 0 && portion <= toll);
  }
  assert.ok(!('sections' in eco || 'guides' in eco));
  const plan = tollPlan({ startAt: '2026-07-01' });
  const { total, saving } = tollEstimate({ road: eco, profileHipass: true }, plan);
  assert.equal(total + saving, eco.outboundToll + eco.returnToll);
  assert.equal(tollEstimate({ road: eco, profileHipass: false }, plan).total, total + saving);
  console.log('전기차 2026년 고속도로 구간', eco.outboundExpressway + eco.returnExpressway,
    '원 · 할인', saving, '원 · 합계', total, '원');
  const demoB = people.find(p => p.id === 'demo-member-b');
  const { contact } = await api('settings/member?id=demo-member-b');
  assert.equal(typeof contact.hipassRegistered, 'boolean');
  assert.equal(demoB.contact.hipassRegistered, contact.hipassRegistered);
  if (demoB?.contact?.address === '인천광역시 남동구 정각로 29' && demoB.contact.vehicle?.endsWith('[KEA:441157719]')) {
    const { road } = await api('settlement/road', { ...route, memberId: demoB.id, originTag: demoB.originTag });
    assert.equal(road.tollClass, 'eco');
    const profileHipass = driverHipass({ mode: '자차', model: contact.vehicle, fuel: '전기' }, contact);
    assert.equal(profileHipass, contact.hipassRegistered);
    assert.equal(tollEstimate({ road: eco, profileHipass }, plan).total, profileHipass ? total : total + saving);
    console.log('PASS · 회원 B 테슬라와 하이패스 등록 여부에 따른 통행료 계산');
  }
  const prices = await api('settlement/prices');
  console.log('단가 항목 수', { oil: prices.oil.length, electric: prices.electric.length, lpg: !!prices.lpg });
  const { hydrogen } = prices;
  assert.ok(hydrogen?.average > 0 && hydrogen.stations.length && hydrogen.checkedAt);
  const row = rider('nexo');
  const selected = transportChange(row, '자차', '현대 2025년식 넥쏘(NH2) FCEV 19인치 [KEA:441157868]',
    (fuel, tier) => fuelPrice(prices, fuel, tier));
  const nexo = withRoad({ ...row, ...selected, profileHipass: true }, eco);
  assert.equal(nexo.efficiency, 95.1);
  assert.equal(nexo.rate, hydrogen.average);
  const kg = (eco.outboundMeters + eco.returnMeters) / 1000 / 95.1;
  const charge = drivingCosts(nexo, plan);
  assert.equal(charge.travel, Math.round(kg * hydrogen.average) + total);
  const station = hydrogen.stations.find(s => s.rate !== hydrogen.average);
  assert.ok(station && station.name && station.address);
  const quoted = { ...nexo, ...hydrogenQuote(hydrogen, station) };
  assert.equal(drivingCosts(quoted, plan).travel, Math.round(kg * station.rate) + total);
  console.log('PASS · 수소 충전소', hydrogen.stations.length, '곳 · 전국 평균', hydrogen.average,
    '원/kg · 넥쏘 충전비', charge.fuel, '원 · 통행료 포함', charge.travel, '원');
  const catalog = await api('recommend/tour');
  assert.ok(catalog.places.length);
  console.log('추천 관광지', catalog.places.length);
  console.log('PASS · 접근 권한, 출발지, 왕복 경로, 경유지, 여행지 추천');
} finally {
  if (cookie) await api('auth', { action: 'logout_all' });
}
await api('profile/address', { query: '서울시청' }, 403);

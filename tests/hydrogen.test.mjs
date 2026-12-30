import assert from 'node:assert/strict';
import test from 'node:test';
import { hydrogenPrices, hydrogenUrl, parseHydrogen } from '../src/lib/hydrogen.ts';
import {
  applyPendingRates, drivingCosts, fuelPrice, hydrogenQuote, needsFuelPrice, problem, rider,
  summarize, tollPlan, tripSchema, withRoad,
} from '../src/lib/trip.ts';
import { catalog, transportChange, vehicleGroups, vehicleValue } from '../src/lib/vehicles.ts';

const listing = `
  <span>전국 평균 <strong>10,634원</strong></span>
  <span>선택지역 평균 <strong>12,000원</strong></span>
  <table><caption>수소충전소 가격정보 (순번, 충전소명, 가격)</caption>
    <thead><tr><th>순번</th><th>상호</th><th>판매가격</th></tr></thead>
    <tbody id="resultArea">
      <tr><td>01</td><td><button><strong class="txt-lg">가상 충전소</strong>
        <p class="txt-sm">서울 테스트로 11500</p></button></td><td><span>9,950</span></td></tr>
      <tr><td>02</td><td><strong>공원 &amp; 광장</strong><p>경기 광장로 5</p></td><td>11200원</td></tr>
      <tr><td>03</td><td><strong>가격 미공개</strong><p>대전 가상로 12345</p></td><td>-</td></tr>
    </tbody></table>
    <table><tr><td>04</td><td><strong>기타</strong><p>부산 기타로 1</p></td><td>12345</td></tr></table>`;
const info = parseHydrogen(listing, new Date('2026-11-01T15:06:30Z'));
const rates = { oil: [], date: '', electric: [], online: false, hydrogen: info };
const road = {
  outboundMeters: 181938, returnMeters: 165487, calculatedAt: '2026-11-01T15:07:30Z',
  originTag: 'a'.repeat(64), tollClass: 'eco', outboundToll: 11000, returnToll: 5600,
  outboundExpressway: 11000, returnExpressway: 5600,
};
const plan = tollPlan({ startAt: '2026-11-30' });
const models = catalog.filter(v => v.family === '넥쏘' && v.fuel === '수소');
const model = models.find(v => v.efficiency === 95.1);
function driver(prices, spec = model) {
  const initial = rider('example');
  const change = transportChange(initial, '자차', vehicleValue(spec, spec.year || spec.release),
    (fuel, tier) => fuelPrice(prices, fuel, tier));
  return withRoad({ ...initial, ...change, profileHipass: true }, road);
}
function trip(row, locked = false) {
  return { destination: '대전시청', mode: 'fund', riders: [row], costs: [], tollPlan: plan, locked, paid: [] };
}

test('전국 평균과 충전소별 원/kg을 구분하고 한국 조회 시각을 기록한다', () => {
  assert.deepEqual(info, {
    average: 10634, checkedAt: '2026-11-02 00:06',
    stations: [
      { name: '가상 충전소', address: '서울 테스트로 11500', rate: 9950 },
      { name: '공원 & 광장', address: '경기 광장로 5', rate: 11200 },
    ],
  });
  for (const price of ['0', '12,34', '12,000.50', '1,000,000', '', '-9,500']) {
    assert.equal(parseHydrogen(listing.replace('10,634', price)), undefined, price);
  }
  for (const page of ['', listing.replace('전국 평균', '지역 평균'), listing.replace('수소충전소', '주유소'),
    listing.replace('판매가격', '수소잔량'), listing.replace('판매가격', '판매가격(원/L)'),
    listing.replace('9,950', '0').replace('11200원', '문의')]) {
    assert.equal(parseHydrogen(page), undefined);
  }
  assert.equal(parseHydrogen(listing.replace('판매가격', '판매가격(원 / kg)')).average, 10634);
});

test('조회 실패는 임의 단가로 대체하지 않고 검증된 수소 가격표만 재사용한다', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, hydrogenUrl);
    calls++;
    if (calls === 1) throw Error('network');
    if (calls === 2) return new Response(listing, { status: 503 });
    return new Response(calls === 3 ? '점검 중' : listing);
  });
  for (let i = 0; i < 3; i++) assert.equal(await hydrogenPrices(), undefined);
  assert.equal((await hydrogenPrices()).average, 10634);
  assert.equal((await hydrogenPrices()).stations.length, 2);
  assert.equal(calls, 4);
});

test('넥쏘 개별 사양과 연비 묶음에 km/kg과 전국 평균을 적용하고 왕복 충전비만 한 번 반올림한다', () => {
  assert.ok(models.length && model);
  for (const spec of [...models, ...vehicleGroups(models, 2026)]) {
    const r = driver(rates, spec);
    assert.equal(r.fuel, '수소');
    assert.equal(r.rate, 10634);
    assert.match(r.source, /전국 평균.*2026-11-02 00:06/);
    assert.equal(r.efficiency, spec.efficiency);
    assert.equal(r.km, 347.425);
    const fuel = Math.round(347.425 * 10634 / spec.efficiency);
    assert.deepEqual(drivingCosts(r, plan), { fuel, toll: 11620, travel: fuel + 11620 });
    assert.equal(drivingCosts({ ...r, profileHipass: false }, plan).travel, fuel + 16600);
    assert.equal(drivingCosts({ ...r, tollOverride: 0 }, plan).travel, fuel);
  }
});

test('충전소 판매가, 수기 단가와 실제 거리는 경로 재조회 후에도 유지되고 정산·송금에 포함된다', () => {
  const station = hydrogenQuote(info, info.stations[0]);
  assert.equal(station.rate, 9950);
  assert.match(station.source, /가상 충전소/);
  for (const quote of [station, { rate: 11350, source: '직접 입력' }]) {
    const row = withRoad({ ...driver(rates), ...quote, km: 300, manualKm: true }, { ...road, outboundMeters: 190000 });
    const saved = tripSchema.parse(trip(row, true));
    assert.equal(problem(saved), '');
    assert.equal(saved.riders[0].source, quote.source);
    assert.equal(saved.riders[0].rate, quote.rate);
    const total = Math.round(300 * quote.rate / 95.1) + 11620;
    assert.equal(summarize(saved).total, total);
    assert.equal(summarize(saved).transfers[0].amount, total);
    assert.equal(applyPendingRates(saved, rates), saved);
    assert.equal(applyPendingRates(trip(row), rates).riders[0], row);
  }
});

test('가격 응답 전 자차 선택과 과거 빈 초안은 자동으로 채우고, 수기 단가를 보존한다', () => {
  const pending = driver(null);
  assert.ok(needsFuelPrice(pending, null));
  const draft = tripSchema.parse(trip(pending));
  assert.ok(needsFuelPrice(draft.riders[0], rates));
  for (const t of [trip(pending), draft]) assert.equal(applyPendingRates(t, rates).riders[0].rate, 10634);
  const typed = { ...pending, rate: 10200, source: '직접 입력' };
  assert.equal(applyPendingRates(trip(typed), rates).riders[0].rate, 10200);
  const cleared = { ...pending, rate: 0, source: '직접 입력', ratePending: false };
  assert.equal(needsFuelPrice(cleared, rates), false);
  const missing = { ...rates, hydrogen: undefined };
  const failed = applyPendingRates(trip(pending), missing);
  assert.equal(failed.riders[0].rate, 0);
  assert.equal(needsFuelPrice(failed.riders[0], missing), false);
  assert.match(problem({ ...failed, locked: true }), /단가/);
  assert.equal(applyPendingRates(failed, rates).riders[0].rate, 10634);
});

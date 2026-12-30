import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeTag } from '../src/lib/road-origin.ts';
import { MAX_WAYPOINTS as providerLimit } from '../src/lib/road-provider.ts';
import {
  MAX_WAYPOINTS,
  clearRoad,
  drive,
  drivingCosts,
  eventDestination,
  moveTrip,
  problem,
  refreshOrigins,
  rider,
  roadKm,
  roadToll,
  roadRequest,
  summarize,
  tripSchema,
  withRoad,
} from '../src/lib/trip.ts';

const person = { memberId: 'a', address: '가상시 모임길 30' };
const road = {
  outboundMeters: 137025,
  returnMeters: 145104,
  originTag: homeTag(person),
  calculatedAt: '2026-12-27T09:00:00.000Z',
};
const car = {
  ...rider('a'),
  mode: '자차',
  model: 'K5',
  rate: 1806.19,
  efficiency: 13.7,
  waypoints: ['A 휴게소', 'B 주차장'],
};
const mapped = withRoad(car, road);
const trip = {
  mode: 'fund',
  destination: '가상시 여행로 123',
  riders: [mapped],
  locked: false,
  paid: [],
  costs: [],
};

const priced = { ...road, outboundToll: 7900, returnToll: 8500 };

test('왕복 통행료는 연료비나 충전비에 한 번만 추가되며 동승자에게 중복되지 않는다', () => {
  const driver = withRoad(car, priced);
  const fuel = Math.round(282.129 * 1806.19 / 13.7);
  assert.equal(roadToll(priced), 16400);
  assert.deepEqual(drivingCosts(driver), { fuel, toll: 16400, travel: fuel + 16400 });
  assert.equal(drive({ ...driver, fuel: '전기', efficiency: 5.2, rate: 325.6 }),
    Math.round(282.129 * 325.6 / 5.2) + 16400);
  assert.equal(drive({ ...driver, mode: '동승', tollOverride: 5000 }), 0);
  const carpool = { ...trip, riders: [driver, { ...rider('b'), mode: '동승' }],
    costs: [{ memberId: 'a', amount: 501, checked: true, label: '주차' }] };
  const amount = fuel + 16400 + 501;
  const fund = summarize(carpool);
  assert.equal(fund.total, amount);
  assert.deepEqual(fund.transfers, [{ key: '>a', from: '', to: 'a', amount }]);
  const split = summarize({ ...carpool, mode: 'split' });
  assert.equal(split.total, amount);
  assert.deepEqual(split.transfers, [{ key: 'b>a', from: 'b', to: 'a', amount: Math.floor(amount / 2) }]);
});

test('통행료 전액 면제와 수기 납부액은 저장·재조회 후에도 유지되고 거리와 독립적으로 복원된다', () => {
  const next = { ...priced, returnToll: 0, returnMeters: 149010 };
  for (const tollOverride of [0, 8200]) {
    const entered = { ...withRoad(car, priced), tollOverride, manualKm: true, km: 301.2 };
    const saved = tripSchema.parse(JSON.parse(JSON.stringify({ ...trip, riders: [entered] })));
    const updated = withRoad(saved.riders[0], next);
    assert.equal(updated.km, 301.2);
    assert.equal(drivingCosts(updated).toll, tollOverride);
    assert.equal(drive(updated), Math.round(301.2 * 1806.19 / 13.7) + tollOverride);
    assert.equal(drivingCosts({ ...updated, tollOverride: undefined }).toll, 7900);
    assert.equal(clearRoad(updated).tollOverride, tollOverride);
  }
  assert.equal(roadToll({ ...priced, outboundToll: 0, returnToll: 0 }), 0);
  assert.equal(roadToll({ ...priced, outboundToll: 0 }), 8500);
});

test('통행료가 없는 과거 정산과 이미 송금한 비용은 보존하고 주소 변경 시 미확정 예상액만 지운다', () => {
  assert.equal(roadToll(road), undefined);
  assert.equal(drive(mapped), Math.round(mapped.km * mapped.rate / mapped.efficiency));
  assert.equal(problem({ ...trip, locked: true }), '');
  const current = { ...trip, riders: [withRoad(car, priced)] };
  const paid = { ...current, locked: true, paid: ['>a'] };
  assert.equal(problem(paid), '');
  assert.deepEqual(summarize(moveTrip(paid, '다른 곳')), summarize(paid));
  assert.equal(summarize(moveTrip(current, '다른 곳')).total, 0);
  assert.equal(summarize(refreshOrigins(current, [{ id: 'a', originTag: 'x'.repeat(64) }])).total, 0);
  const manual = { ...trip, riders: [{ ...car, km: 100, tollOverride: 7000 }] };
  assert.equal(summarize(moveTrip(manual, '다른 곳')).total, drive({ ...car, km: 100 }) + 7000);
});

test('미조회 편도는 무료 처리하지 않고 원 단위의 실제 납부액으로 확정할 수 있다', () => {
  const partial = withRoad(car, { ...priced, returnToll: null });
  assert.equal(roadToll(partial.road), undefined);
  const lock = r => ({ ...trip, locked: true, riders: [r] });
  assert.match(problem(lock(partial)), /통행료/);
  assert.equal(problem(lock({ ...partial, tollOverride: 0 })), '');
  for (const amount of [-1, 0.2, '100', Number.NaN, 1e9]) {
    assert.equal(tripSchema.safeParse(lock({ ...partial, tollOverride: amount })).success, false);
    assert.equal(tripSchema.safeParse(lock({ ...partial, road: { ...priced, outboundToll: amount } })).success, false);
  }
});

test('일정 주소·장소명 순서로 정산 도착지를 정하고 지도 링크는 제외한다', () => {
  assert.equal(eventDestination({ address: ' 주소 ', location: '장소' }), '주소');
  assert.equal(eventDestination({ address: null, location: ' 장소 ' }), '장소');
  assert.equal(eventDestination({ address: ' ', location: 'https://example.org' }), '');
});

test('도착지 변경 시 수동 거리와 경유지는 유지하고 미지급 확정과 자동 거리만 초기화한다', () => {
  const previous = { ...trip, locked: true, riders: [mapped, { ...mapped, memberId: 'b', manualKm: true, km: 123 }] };
  const next = moveTrip(previous, '다른 곳');
  assert.equal(next.locked, false);
  assert.deepEqual(next.riders.map(r => r.km), [0, 123]);
  assert(next.riders.every(r => !r.road));
  assert.deepEqual(next.riders[0].waypoints, car.waypoints);
  assert.equal(previous.riders[0].road, road);
  assert.equal(problem(next), '');
});

test('지급 이후 도착지를 여러 번 수정해도 최초 정산 기준은 보존되고 원위치로 복구할 수 있다', () => {
  const paid = { ...trip, locked: true, paid: ['>a'] };
  const moved = moveTrip(moveTrip(paid, '변경'), '');
  assert.equal(moved.paidDestination, trip.destination);
  assert.equal(moved.destination, '');
  assert.equal(problem(moved), '');
  assert.deepEqual(moveTrip(moved, trip.destination), paid);
  const reopened = moveTrip({ ...moved, paid: [] }, moved.destination);
  assert.equal(reopened.paidDestination, undefined);
  assert.equal(reopened.riders[0].km, 0);
  assert.equal(reopened.locked, false);
});

test('왕복은 각 방향의 미터를 합산하고 교통비에서 한 번만 반올림한다', () => {
  assert.equal(roadKm(road), 282.129);
  assert.equal(mapped.km, 282.129);
  assert.equal(drive(mapped), Math.round((282.129 * 1806.19) / 13.7));
  assert.equal(
    drive({ ...mapped, fuel: '전기', efficiency: 5.2, rate: 325.6 }),
    Math.round((282.129 * 325.6) / 5.2),
  );
  assert.equal(problem({ ...trip, locked: true }), '');
  assert.ok(problem({ ...trip, riders: [{ ...mapped, km: 123 }] }));
});

test('실측 보정값과 과거 수기 정산은 재조회로 덮어쓰지 않는다', () => {
  const manual = { ...mapped, manualKm: true, km: 301.2 };
  const updated = { ...road, returnMeters: 149010 };
  assert.equal(withRoad(manual, updated).km, 301.2);
  assert.equal(withRoad(mapped, updated).km, 286.035);
  const legacy = { ...car, km: 190 };
  assert.equal(withRoad(legacy, road).km, 190);
  assert.equal(problem(tripSchema.parse({ ...trip, riders: [legacy], locked: true })), '');
  const saved = tripSchema.parse(JSON.parse(JSON.stringify({ ...trip, riders: [manual] })));
  assert.deepEqual(saved.riders[0], manual);
  assert.equal(clearRoad(manual).km, 301.2);
  assert.equal(clearRoad(mapped).km, 0);
  assert.equal(clearRoad(mapped).road, undefined);
  assert.equal(withRoad({ ...manual, manualKm: false, km: roadKm(road) }, updated).km, 286.035);
});

test('집 주소 변경은 미확정 자동 거리만 무효화하며 계좌 변경은 영향이 없다', () => {
  const same = [{ id: 'a', originTag: homeTag({ ...person, account: '001' }) }];
  const moved = [{ id: 'a', originTag: homeTag({ ...person, address: '다른시 여행로 55' }) }];
  assert.equal(refreshOrigins(trip, same).riders[0].km, 282.129);
  assert.equal(refreshOrigins(trip, moved).riders[0].km, 0);
  assert.equal(refreshOrigins({ ...trip, locked: true }, moved).riders[0].km, 282.129);
  assert.equal(
    refreshOrigins({ ...trip, riders: [{ ...mapped, km: 285, manualKm: true }] }, moved).riders[0].km,
    285,
  );
});

test('경유지 최대 5곳, 서버 등록 주소만 사용', () => {
  assert.equal(MAX_WAYPOINTS, providerLimit);
  const req = {
    memberId: 'a',
    originTag: road.originTag,
    destination: trip.destination,
    waypoints: ['A', 'B', 'C', 'D', 'E'],
  };
  assert.ok(roadRequest.safeParse(req).success);
  for (const extra of [
    { waypoints: [...req.waypoints, 'F'] },
    { waypoints: [' '] },
    { destination: '' },
    { address: '별도 입력' },
  ])
    assert.equal(roadRequest.safeParse({ ...req, ...extra }).success, false);
});

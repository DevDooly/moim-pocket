import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeTag } from '../src/lib/road-origin.ts';
import { MAX_WAYPOINTS as providerLimit } from '../src/lib/road-provider.ts';
import {
  MAX_WAYPOINTS,
  clearRoad,
  drive,
  eventDestination,
  moveTrip,
  problem,
  refreshOrigins,
  rider,
  roadKm,
  roadRequest,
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

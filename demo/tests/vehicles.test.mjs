import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { demoVehicles } from '../overrides/lib/demo-vehicles.ts';
import { applyPendingRates, drive, fuelPrice, rider, summarize, tripSchema, withRoad } from '../../src/lib/trip.ts';
import { resolveVehicle, transportChange } from '../../src/lib/vehicles.ts';

const fixtures = [
  ['demo-admin', '아반떼', '보통휘발유', 15, 1675.3],
  ['demo-member-a', '쏘렌토', '경유', 14.3, 1523.7],
  ['demo-member-b', '모델 Y', '전기', 5.6, 333.86],
  ['demo-member-c', 'QM6', 'LPG', 8.9, 1034.5],
];
const rates = { oil: [1675.3, 1523.7], electric: [295, 307.2, 325.6, 348.4, 393.1],
  lpg: 1034.5, lpgDate: '테스트', date: '테스트', online: true };
const trip = riders => ({ riders, destination: '서울숲', costs: [], mode: 'fund', locked: false, paid: [] });
const driver = (id, prices) => {
  const row = rider(id);
  const patch = transportChange(row, '자차', demoVehicles[id], fuel => fuelPrice(prices, fuel));
  return { ...row, ...patch };
};
const road = { outboundMeters: 8917, returnMeters: 8092, originTag: 'a'.repeat(64), calculatedAt: new Date().toISOString() };

test('하이패스 이전은 변경되지 않은 예시 테슬라만 등록하고 방문자 차량과 기존 회원은 미등록으로 둔다', t => {
  const migration = readFileSync(new URL('../migrations/0004_hipass.sql', import.meta.url), 'utf8');
  const id = 'demo-member-b';
  for (const vehicle of [demoVehicles[id], '방문자의 다른 전기차']) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec('CREATE TABLE MemberContact (memberId TEXT PRIMARY KEY, vehicle TEXT, version INTEGER)');
    db.prepare('INSERT INTO MemberContact VALUES (?, ?, 1), (?, ?, 4)').run(id, vehicle, 'other', demoVehicles[id]);
    db.exec(migration);
    const read = db.prepare('SELECT hipassRegistered, version FROM MemberContact WHERE memberId = ?');
    const enrolled = Number(vehicle === demoVehicles[id]);
    assert.deepEqual({ ...read.get(id) }, { hipassRegistered: enrolled, version: 1 + enrolled });
    assert.deepEqual({ ...read.get('other') }, { hipassRegistered: 0, version: 4 });
  }
});

test('차량 이전은 가상 회원의 빈 칸에만 초기 차량을 채우고 기존 입력과 버전을 보존한다', t => {
  const migration = readFileSync(new URL('../migrations/0003_example_vehicles.sql', import.meta.url), 'utf8');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE MemberContact (memberId TEXT PRIMARY KEY, vehicle TEXT, version INTEGER)');
  for (const id of [...Object.keys(demoVehicles), 'other']) {
    db.prepare('INSERT INTO MemberContact VALUES (?, ?, 2)').run(id, '');
  }
  db.exec(migration);
  const read = db.prepare('SELECT vehicle, version FROM MemberContact WHERE memberId = ?');
  for (const [id, vehicle] of Object.entries(demoVehicles)) {
    assert.deepEqual({ ...read.get(id) }, { vehicle, version: 3 });
  }
  assert.deepEqual({ ...read.get('other') }, { vehicle: '', version: 2 });
  db.exec("UPDATE MemberContact SET vehicle = '직접 등록한 차' WHERE memberId = 'demo-admin'");
  db.exec(migration);
  assert.deepEqual({ ...read.get('demo-admin') }, { vehicle: '직접 등록한 차', version: 3 });
  assert.equal(read.get('demo-member-b').version, 3);
});

test('네 가상 회원의 차량은 인증 사양으로 인식되고 왕복 거리와 연료별 단가로 원 단위 정산한다', () => {
  const rows = [];
  let total = 0;
  for (const [id, model, fuel, efficiency, rate] of fixtures) {
    assert.equal(resolveVehicle(demoVehicles[id]).spec.family, model);
    const r = withRoad(driver(id, rates), road);
    assert.deepEqual([r.mode, r.fuel, r.efficiency, r.rate, r.km], ['자차', fuel, efficiency, rate, 17.009]);
    const expected = Math.round(17.009 / efficiency * rate);
    assert.equal(drive(r), expected);
    rows.push(r);
    total += expected;
  }
  assert.equal(summarize(trip(rows)).total, total);
});

test('단가보다 경로가 먼저 도착해도 같은 금액이며 임시 표시는 저장되지 않는다', () => {
  const pending = trip(fixtures.map(([id]) => withRoad(driver(id, null), road)));
  assert.ok(pending.riders.every(r => r.ratePending && !r.rate));
  assert.ok(tripSchema.parse(pending).riders.every(r => !('ratePending' in r)));
  const ready = applyPendingRates(pending, rates);
  assert.deepEqual(ready, trip(fixtures.map(([id]) => withRoad(driver(id, rates), road))));
  assert.equal(applyPendingRates(ready, rates), ready);
});

test('전기차는 출력 선택 없이 5개 공공요금의 단순 평균을 적용하고 과거 출력별 단가는 유지한다', () => {
  for (const tier of [0, 1, 2, 3, 4]) {
    const unpriced = { ...driver('demo-member-b', null), tier };
    const [priced] = applyPendingRates(trip([unpriced]), rates).riders;
    assert.equal(priced.rate, 333.86);
    assert.match(priced.source, /5개 구간 평균/);
    const saved = { ...priced, rate: rates.electric[tier], source: '공공요금 2026.08 시행' };
    assert.equal(applyPendingRates(trip([saved]), rates).riders[0], saved);
  }
  const updated = { ...rates, electric: [245.5, 293.1, 314, 315.2, 349.3] };
  assert.equal(driver('demo-member-b', updated).rate, 303.42);
  assert.equal(driver('demo-member-b', { ...rates, electric: [300, 320] }).rate, 0);
  assert.match(driver('demo-member-b', { ...rates, online: false }).source, /저장본/);
});

test('평균가 재조회로 비어 있는 운전자 단가만 다시 채운다', () => {
  const unavailable = { oil: [], date: '', electric: [], online: false };
  for (const [id, , , , rate] of fixtures) {
    const row = driver(id, unavailable);
    assert.equal(row.rate, 0);
    const requested = { ...row, ratePending: true };
    const unchanged = { ...row, memberId: 'manual', rate: 1200, source: '직접 입력' };
    const [retried, manual] = applyPendingRates(trip([requested, unchanged]), rates).riders;
    assert.equal(retried.rate, rate);
    assert.ok(!retried.ratePending);
    assert.equal(manual, unchanged);
  }
});

test('늦게 도착한 평균 단가는 수기 입력·기존 기록·확정 기록을 바꾸지 않는다', () => {
  const charging = { ...driver('demo-member-b', null), tier: 4 };
  const manual = { ...driver('demo-admin', null), rate: 1850, source: '직접 입력' };
  const prior = { ...driver('demo-member-a', rates), rate: 1700 };
  const blank = { ...driver('demo-member-c', rates), rate: 0, source: '' };
  const input = trip([charging, manual, prior, blank]);
  const [electric, typed, saved, unpriced] = applyPendingRates(input, rates).riders;
  assert.equal(electric.rate, 333.86);
  assert.equal(typed.rate, 1850);
  assert.equal(typed.source, '직접 입력');
  assert.equal(saved, prior);
  assert.equal(unpriced, blank);
  const locked = { ...input, locked: true };
  assert.equal(applyPendingRates(locked, rates), locked);
  const [offline] = applyPendingRates(trip([charging]), { ...rates, electric: [] }).riders;
  assert.equal(offline.rate, 0);
  assert.ok(!offline.ratePending);
});

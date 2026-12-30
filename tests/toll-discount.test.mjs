import test from 'node:test';
import assert from 'node:assert/strict';
import {
  drivingCosts, moveTrip, problem, rider, roadRequest, summarize, tollEstimate, tollPlan,
  tripSchema, withRoad,
} from '../src/lib/trip.ts';
import {
  catalog, driverHipass, profileEcoFuel, profileHipassValue, transportChange, vehicleGroups, vehicleTollClass, vehicleValue,
} from '../src/lib/vehicles.ts';

const at = startAt => tollPlan({ startAt });
const plan = at('2026-07-01');
const road = {
  outboundMeters: 170965, returnMeters: 160069,
  calculatedAt: '2027-01-05T04:00:00Z', originTag: 'a'.repeat(64),
  tollClass: 'eco', outboundToll: 7900, returnToll: 8500,
  outboundExpressway: 7100, returnExpressway: 7700,
};
const car = withRoad({ ...rider('a'), mode: '자차', model: '전기차', fuel: '전기', rate: 325.6, efficiency: 5.6 }, road);
const trip = { destination: '서울숲', mode: 'fund', riders: [car], costs: [], tollPlan: plan, locked: true, paid: [] };

test('전기·수소차 할인 등록은 같은 회원 차량에만 적용하고 차량 교체 시 초기화한다', () => {
  for (const [family, fuel] of [['모델 Y', '전기'], ['넥쏘', '수소']]) {
    const rows = catalog.filter(v => v.family === family && v.fuel === fuel);
    for (const v of [rows[0], ...vehicleGroups(rows, 0)]) {
      const vehicle = vehicleValue(v, v.year);
      const selected = { ...car, ...transportChange(rider('a'), '자차', vehicle, () => ({ rate: 320, source: 'QA' })) };
      const contact = { vehicle, hipassRegistered: true };
      assert.equal(profileEcoFuel(vehicle), fuel);
      assert.equal(profileHipassValue(contact), true);
      assert.equal(profileHipassValue({ vehicle }, contact), true);
      assert.equal(profileHipassValue({ vehicle: '다른 EV' }, contact), false);
      assert.equal(profileHipassValue({ vehicle, hipassRegistered: false }, contact), false);
      assert.equal(driverHipass({ ...selected, mode: '동승' }, contact), undefined);
      for (const [profile, expected] of [[contact, true], [{ vehicle }, false], [null, false],
        [{ ...contact, vehicle: '다른 EV' }, false], [{ ...contact, hipassRegistered: false }, false]]) {
        const profileHipass = driverHipass(selected, profile);
        assert.equal(profileHipass, expected);
        const saved = tripSchema.parse({ ...trip, riders: [{ ...selected, profileHipass }] });
        assert.equal(summarize(saved).rows[0].toll, expected ? 11960 : 16400);
      }
    }
  }
});

test('직접 입력한 친환경차를 인식하고 하이브리드와 내연기관, 경차에 할인 중복 적용을 막는다', () => {
  for (const [model, energy] of [['넥쏘', '수소'], ['QA EV', '전기'], ['수소차', '수소'], ['테슬라', '전기']]) {
    assert.equal(profileEcoFuel(model), energy);
    assert.equal(transportChange(rider('a'), '자차', model, () => ({ rate: 0, source: '' })).fuel, energy);
  }
  const plugIn = catalog.find(v => v.electric);
  for (const vehicle of ['', '경유', '니로 HEV', '차량 PHEV', '전기 하이브리드', vehicleValue(plugIn, plugIn.year)]) {
    assert.equal(profileHipassValue({ vehicle, hipassRegistered: true }), false);
  }
  const vehicle = '기아 레이 EV';
  assert.equal(driverHipass({ ...car, model: vehicle }, { vehicle, hipassRegistered: true }), undefined);
});

test('여행별 변경과 0원 실납부액은 회원 설정보다 우선하고 이전 확정 금액은 유지한다', () => {
  for (const profileHipass of [true, false]) {
    for (const noEcoDiscount of [true, false]) {
      const saved = tripSchema.parse({ ...trip, riders: [{ ...car, profileHipass, noEcoDiscount }] });
      assert.equal(summarize(saved).rows[0].toll, noEcoDiscount ? 16400 : 11960);
      assert.equal(drivingCosts({ ...saved.riders[0], tollOverride: 0 }, plan).toll, 0);
    }
  }
  assert.equal(summarize(tripSchema.parse(trip)).rows[0].toll, 11960);
});

test('공단 인증, 연비 묶음, 등록 차량 불러오기에서 같은 통행료 차종을 선택한다', () => {
  for (const [family, fuel, expected] of [
    ['레이', '전기', 'light'], ['레이', 'LPG', 'light'], ['모닝', '보통휘발유', 'light'],
    ['캐스퍼', '보통휘발유', 'light'], ['캐스퍼', '전기', 'eco'], ['스파크', '보통휘발유', 'light'],
    ['다마스', 'LPG', 'light'], ['라보 EV', '전기', 'light'], ['스토닉', '보통휘발유', 'standard'],
    ['모델 Y', '전기', 'eco'], ['넥쏘', '수소', 'eco'], ['쏘렌토', '경유', 'standard'],
  ]) {
    const rows = catalog.filter(v => v.family === family && v.fuel === fuel);
    assert.ok(rows.length, family);
    for (const v of [...rows, ...vehicleGroups(rows, 0)]) {
      const model = vehicleValue(v, v.year);
      const patch = transportChange(rider('a'), '자차', model, () => ({ rate: 300, source: 'test' }));
      assert.equal(vehicleTollClass(patch), expected, model);
    }
  }
  const plugIn = catalog.find(v => v.electric);
  assert.equal(vehicleTollClass({ model: vehicleValue(plugIn, plugIn.year), fuel: '전기' }), 'standard');
});

test('수기·이전 차량의 차명을 구분하고 하이브리드나 동명이차에 할인을 잘못 붙이지 않는다', () => {
  for (const [model, fuel, expected] of [
    ['레이 1.0 14″', '보통휘발유', 'light'], ['기아 레이 EV', '전기', 'light'],
    ['현대 캐스퍼 일렉트릭', '전기', 'eco'], ['모닝', 'LPG', 'light'],
    ['레인지로버', '경유', 'standard'], ['싼타페 PHEV', '전기', 'standard'],
    ['직접 입력', '전기', 'eco'], ['', '전기', 'standard'],
  ]) assert.equal(vehicleTollClass({ model, fuel }), expected, model);
  const base = { memberId: 'a', originTag: road.originTag, destination: '서울숲', waypoints: [] };
  assert.ok(roadRequest.safeParse({ ...base, tollClass: 'light' }).success);
  assert.ok(!roadRequest.safeParse({ ...base, tollClass: 'taxi' }).success);
  assert.ok(!roadRequest.safeParse({ ...base, percent: 90 }).success);
});

test('한국 시간 여행일 기준으로 할인 기간과 연도가 바뀌며 종료일이 없으면 같은 날을 쓴다', () => {
  for (const [date, rate] of [['2017-09-17', 0], ['2017-09-18', 50], ['2024-12-31', 50],
    ['2025-01-01', 40], ['2026-01-01', 30], ['2027-01-01', 20], ['2028-01-01', 0]]) {
    const p = at(date);
    assert.deepEqual(p.outbound, { date, percent: rate });
    assert.deepEqual(p.returning, p.outbound);
  }
  const overnight = tollPlan({ startAt: '2026-12-31T14:59:59Z', endAt: new Date('2026-12-31T15:00:00Z') });
  assert.equal(overnight.outbound.percent, 30);
  assert.equal(overnight.returning.percent, 20);
  assert.equal(tollEstimate(car, overnight).total, 5770 + 6960);
});

test('고속도로만 할인하고 일반 유료도로는 유지하며, 하이패스 미등록과 실납부액이 우선한다', () => {
  const cost = tollEstimate(car, plan);
  assert.equal(cost.total, 11960);
  assert.equal(cost.saving, 4440);
  assert.equal(cost.out.amount, 5770);
  assert.equal(cost.back.amount, 6190);
  assert.equal(drivingCosts({ ...car, noEcoDiscount: true }, plan).toll, 16400);
  assert.equal(drivingCosts(car, at('2028-01-01')).toll, 16400);
  for (const tollOverride of [0, 12870]) {
    const edited = withRoad({ ...car, tollOverride }, { ...road, outboundToll: 8200 });
    assert.equal(drivingCosts(edited, plan).toll, tollOverride);
    assert.equal(drivingCosts({ ...edited, tollOverride: undefined }, plan).toll, 12260);
  }
  const cityOnly = withRoad(car, { ...road, outboundExpressway: 0, returnExpressway: 0 });
  assert.equal(tollEstimate(cityOnly, plan).total, 16400);
  const unknown = withRoad(car, { ...road, outboundExpressway: null });
  assert.equal(tollEstimate(unknown, plan).unknown, true);
  assert.equal(tollEstimate(unknown, plan).total, 7900 + 6190);
  assert.ok(problem({ ...trip, riders: [withRoad(car, { ...road, outboundExpressway: 9000 })] }));
});

test('이미 할인된 경차 통행료, 이전 확정액과 직접 입력액에는 할인율을 중복 적용하지 않는다', () => {
  const light = withRoad(car, { ...road, tollClass: 'light', outboundToll: 3950, returnToll: 4250,
    outboundExpressway: undefined, returnExpressway: undefined });
  assert.equal(drivingCosts(light, plan).toll, 8200);
  const legacy = withRoad(car, { ...road, tollClass: undefined, outboundExpressway: undefined, returnExpressway: undefined });
  assert.equal(drivingCosts(legacy).toll, 16400);
  assert.equal(drivingCosts(legacy, plan).toll, 16400);
  assert.equal(drivingCosts({ ...light, tollOverride: 0 }, plan).toll, 0);
});

test('방향별 전자결제 10원 단위와 미등록 하이패스 선택이 저장 후에도 유지된다', () => {
  const adjusted = withRoad(car, { ...road, outboundToll: 1250, outboundExpressway: 1250 });
  assert.equal(tollEstimate(adjusted, plan).out.amount, 880);
  const saved = tripSchema.parse({ ...trip, riders: [{ ...car, noEcoDiscount: true }] });
  assert.equal(summarize(saved).rows[0].toll, 16400);
  assert.equal(summarize({ ...trip, riders: [{ ...car, tollOverride: 3210 }] }).rows[0].toll, 3210);
});

test('할인액이 저장·재조회, 확정 후 일정 변경, 송금 및 균등 분담에 일관되게 반영된다', () => {
  const saved = tripSchema.parse(JSON.parse(JSON.stringify({ ...trip, paid: ['>a'] })));
  assert.equal(problem(saved), '');
  const expected = Math.round(car.km * car.rate / car.efficiency) + 11960;
  assert.equal(summarize(saved).total, expected);
  assert.equal(summarize(saved).transfers[0].amount, expected);
  assert.deepEqual(summarize(moveTrip(saved, '다른 여행지')), summarize(saved));
  const split = summarize({ ...trip, mode: 'split', riders: [car, { ...rider('b'), mode: '동승' }] });
  assert.equal(split.transfers[0].amount, Math.floor(expected / 2));
});

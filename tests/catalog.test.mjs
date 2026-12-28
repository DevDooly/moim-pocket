import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drive, fuels, problem, profile, rider, tripSchema } from '../src/lib/trip.ts';
import {
  catalog, fuelUnit, keaUrl, makes, maxYear, resolveVehicle, specsFor,
  suggestions, transportChange, vehicleGroups, vehicleLabel, vehiclePreset, vehicleValue,
} from '../src/lib/vehicles.ts';

test('공단 목록에 국산·수입차와 전기차가 포함되며 모든 인증번호와 표시연비가 유효하다', () => {
  assert.ok(catalog.length >= 4000);
  assert.ok(makes.length >= 50);
  assert.ok(new Set(catalog.map(v => v.make + '/' + v.family)).size >= 300);
  assert.ok(catalog.filter(v => v.fuel === '전기').length >= 500);
  assert.equal(new Set(catalog.map(v => v.id)).size, catalog.length);
  assert.deepEqual(new Set(catalog.map(v => v.fuel)), new Set(fuels));
  for (const v of catalog) {
    assert.match(v.id, /^\d{9}$/);
    assert.ok(makes.includes(v.make) && v.family.trim() && v.name.trim(), v.id);
    assert.ok(Number.isInteger(v.release) && v.release >= 1990 && v.release <= maxYear, v.id);
    assert.ok(Number.isFinite(v.combined) && v.combined > 0, v.id);
    if (!v.electric) assert.equal(v.efficiency, v.combined, v.id);
  }
});

test('전체 차량을 회원 정보와 여행 정산에 저장하고 같은 인증번호·연식·연비로 복원한다', () => {
  const contact = { memberId: 'a', address: '', region: '', phone: '', bank: '', account: '', holder: '', version: 0 };
  const trip = { mode: 'fund', destination: '', costs: [], locked: false, paid: [] };
  const base = rider('a');
  const quote = () => ({ rate: 0, source: '' });
  for (const v of catalog) {
    const year = v.year || v.release;
    const value = vehicleValue(v, year);
    const saved = profile.parse({ ...contact, vehicle: value });
    const row = { ...base, ...transportChange(base, '자차', saved.vehicle, quote) };
    const [stored] = tripSchema.parse({ ...trip, riders: [row] }).riders;
    assert.equal(stored.model, value, v.id);
    assert.deepEqual(resolveVehicle(stored.model), { spec: v, year }, v.id);
    assert.equal(stored.fuel, v.fuel, v.id);
    assert.equal(stored.efficiency, v.efficiency, v.id);
  }
});

test('한글·영문·별칭 검색에서 세부 모델이 여러 개여도 같은 차종은 한 번만 추천한다', () => {
  for (const [query, make, family] of [
    ['현대 아이오닉5', '현대', '아이오닉 5'], ['HYUNDAI Avante', '현대', '아반떼'],
    ['ioniq5', '현대', '아이오닉 5'], ['ModelY', '테슬라', '모델 Y'],
    ['소렌토', '기아', '쏘렌토'], ['Kia EV6', '기아', 'EV6'], ['쌍용 토레스', 'KGM', '토레스'],
    ['genesis gv80', '제네시스', 'GV80'], ['비엠 5시리즈', 'BMW', '5시리즈'],
    ['BMW 520i', 'BMW', '5시리즈'], ['벤츠 E클래스', '벤츠', 'E클래스'],
    ['tesla model y', '테슬라', '모델 Y'], ['테슬라 모델Y', '테슬라', '모델 Y'],
  ]) {
    const items = suggestions(query);
    assert.equal(items.filter(s => s.make === make && s.family === family).length, 1, query);
    assert.equal(new Set(items.map(s => s.make + '/' + s.family)).size, items.length, query);
  }
  assert.deepEqual(suggestions('  '), []);
  assert.deepEqual(suggestions('목록에없는차'), []);
});

test('세부 모델로 자동완성을 고르면 다른 엔진의 사양은 제외하고 연식을 다시 선택할 수 있다', () => {
  const hit = suggestions('BMW 520i 2024')[0];
  assert.equal(hit.family, '5시리즈');
  assert.equal(hit.year, 2024);
  assert.equal(hit.filter, 'BMW 520i');
  const models = catalog.filter(v => hit.ids.includes(v.id));
  assert.ok(specsFor(models, 2024).length);
  assert.ok(models.every(v => /520i/i.test(v.name)));
  assert.ok(catalog.some(v => v.make === hit.make && v.family === hit.family && !hit.ids.includes(v.id)));
});

test('같은 연식과 차종에서 연료·효율이 같을 때만 묶고 플러그인은 연비와 전비를 모두 비교한다', () => {
  const base = { ...catalog[0], make: '기아', family: 'K5', year: 2024, fuel: '보통휘발유', efficiency: 12, electric: undefined };
  const trims = [
    base, { ...base, tags: '18인치', name: '다른 사양' },
    { ...base, make: '현대' }, { ...base, family: 'K8' }, { ...base, year: 2023 },
    { ...base, fuel: '경유' }, { ...base, fuel: 'LPG' }, { ...base, fuel: '전기' },
    { ...base, fuel: '수소' }, { ...base, efficiency: 12.1 },
    { ...base, electric: 5.2 }, { ...base, electric: 5.2, tags: '19인치' },
    { ...base, electric: 5.1 }, { ...base, electric: 5.2, efficiency: 11.9 },
  ];
  const grouped = vehicleGroups(trims, 0);
  assert.equal(grouped.length, trims.length - 2);
  assert.deepEqual(grouped.filter(g => g.members.length > 1).map(g => g.members),
    [trims.slice(0, 2), trims.slice(10, 12)]);
});

test('필터 적용 후 묶음을 골라도 대표 사양이나 인증번호를 저장하지 않고 개별 선택도 보존한다', () => {
  const all = specsFor(catalog.filter(v => v.make === '기아' && v.family === '쏘렌토'), 2025);
  const group = vehicleGroups(all, 2025).find(g => g.members.length >= 3);
  const [first, second] = group.members;
  const [filtered] = vehicleGroups([second, first], 2025);
  assert.deepEqual(filtered.members, [second, first]);
  const value = vehicleValue(filtered, 2025);
  assert.equal(value, vehicleValue(group, 2025));
  assert.ok(!value.includes(first.id) && !value.includes(second.id));
  const { spec, year } = resolveVehicle(value);
  assert.equal(year, 2025);
  assert.equal('id' in spec, false);
  assert.equal('name' in spec, false);
  assert.equal(vehicleLabel(spec, year), vehicleLabel(group, 2025));
  assert.equal(resolveVehicle(vehicleValue(second, year)).spec.id, second.id);
  assert.equal(resolveVehicle(value.replace('km/L', 'km/kg')), undefined);
  assert.equal(resolveVehicle(value.replace('2025년식', '1950년식')), undefined);
});

test('모든 묶음이 프로필과 정산에 호환되며 자차 선택 시 전기·휘발유 효율을 각각 복원한다', () => {
  const grouped = vehicleGroups(catalog, 0).filter(g => g.members.length > 1);
  assert.ok(grouped.some(g => g.electric));
  assert.ok(grouped.some(g => g.fuel === '전기'));
  for (const group of grouped) {
    const model = profile.shape.vehicle.parse(vehicleValue(group, group.year));
    const { spec, year } = resolveVehicle(model);
    assert.equal(vehicleValue(spec, year), model);
    const next = transportChange(rider('a'), '자차', model, () => ({ rate: 1000, source: '테스트' }));
    const row = tripSchema.shape.riders.element.parse({ ...rider('a'), ...next });
    assert.equal(row.fuel, group.fuel);
    assert.equal(row.efficiency, group.efficiency);
    if (group.electric) assert.deepEqual(vehiclePreset(model, '전기'), [model, '전기', group.electric, keaUrl]);
  }
});

test('명시된 모델 연식과 출시연도를 구별하고, 연식 미기재 차량만 출시 이후 연식을 선택할 수 있다', () => {
  const certified = catalog.find(v => v.year && v.year !== v.release);
  const unspecified = catalog.find(v => !v.year && v.release < maxYear);
  assert.ok(certified && unspecified);
  assert.deepEqual(specsFor([certified], certified.release), []);
  assert.deepEqual(specsFor([certified], certified.year), [certified]);
  assert.equal(resolveVehicle(vehicleValue(certified, 0)).year, certified.year);
  assert.deepEqual(specsFor([unspecified], unspecified.release - 1), []);
  assert.equal(resolveVehicle(vehicleValue(unspecified, unspecified.release - 1)), undefined);
  assert.equal(resolveVehicle(vehicleValue(unspecified, maxYear + 1)), undefined);
  assert.equal(resolveVehicle(vehicleValue(unspecified, 0)).year, 0);
  assert.equal(resolveVehicle(vehicleValue(unspecified, unspecified.release + 1)).year, unspecified.release + 1);
  assert.equal(resolveVehicle(vehicleLabel(unspecified, 0)), undefined);
  assert.equal(resolveVehicle('다른차 ' + vehicleValue(unspecified, 0)), undefined);
  const match = suggestions('기아 K5 2022년식').find(v => v.make === '기아' && v.family === 'K5');
  assert.equal(match?.year, 2022);
  assert.deepEqual(suggestions('기아 K5 ' + (maxYear + 1)), []);
});

test('PHEV는 표시연비 대신 주행 방식에 맞는 휘발유 연비 또는 전기 전비를 불러온다', () => {
  const hybrids = catalog.filter(v => v.electric != null);
  assert.ok(hybrids.some(v => v.combined !== v.efficiency));
  for (const v of hybrids) {
    const value = vehicleValue(v, v.year);
    assert.ok(v.electric > 0 && v.efficiency > 0);
    assert.deepEqual(vehiclePreset(value), [value, '보통휘발유', v.efficiency, keaUrl]);
    assert.deepEqual(vehiclePreset(value, '전기'), [value, '전기', v.electric, keaUrl]);
  }
});

test('전기·LPG·수소 자차에 알맞은 단위와 단가를 적용하고, 단가가 없으면 정산 확정을 막는다', () => {
  for (const [fuel, unit, rate] of [['전기', 'kWh', 300], ['LPG', 'L', 1200], ['수소', 'kg', 9500]]) {
    const spec = catalog.find(v => v.fuel === fuel);
    const value = vehicleValue(spec, spec.year);
    const base = rider('a');
    const patch = transportChange(base, '자차', value, (selected, tier) => {
      assert.equal(selected, fuel);
      assert.equal(tier, base.tier);
      return { rate, source: '테스트' };
    });
    const row = { ...base, ...patch, km: 125 };
    assert.equal(fuelUnit(row.fuel), unit);
    assert.equal(drive(row), Math.round(125 * rate / spec.combined));
    const trip = { destination: '', mode: 'fund', riders: [row], costs: [], paid: [], locked: true };
    assert.equal(problem(trip), '');
    assert.match(problem({ ...trip, riders: [{ ...row, rate: 0 }] }), /단가/);
  }
});

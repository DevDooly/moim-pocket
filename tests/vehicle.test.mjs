import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rider, drive } from '../src/lib/trip.ts';
import { cars, transportChange } from '../src/lib/vehicles.ts';

const noQuote = () => assert.fail('단가를 다시 적용하면 안 됩니다.');

test('등록 차량과 같은 사양이면 자차 선택 시 연료, 효율, 단가를 함께 적용한다', () => {
  const r = rider('one');
  for (const [model, fuel, efficiency] of cars) {
    const price = (selected, tier) => {
      assert.equal(selected, fuel);
      assert.equal(tier, r.tier);
      return { rate: 300, source: '테스트' };
    };
    const patch = transportChange(r, '자차', model, price);
    assert.deepEqual(patch, { mode: '자차', model, fuel, efficiency, rate: 300, source: '테스트' });
    assert.equal(drive({ ...r, ...patch, km: 100 }), Math.round(30000 / efficiency));
  }
});

test('차량이 없거나 다른 이동수단이면 차종은 비워두고, 직접 등록한 차종은 이름만 적용한다', () => {
  const r = rider('one');
  for (const vehicle of [undefined, '', '  ']) {
    assert.deepEqual(transportChange(r, '자차', vehicle, noQuote), { mode: '자차' });
  }
  assert.deepEqual(transportChange(r, '동승', cars[0][0], noQuote), { mode: '동승' });
  assert.deepEqual(transportChange(r, '자차', ' 직접 입력한 차 ', noQuote), {
    mode: '자차', model: '직접 입력한 차',
  });
});

test('기존 여행의 차량과 수기 입력은 회원 프로필이 바뀌어도 덮어쓰지 않는다', () => {
  for (const saved of [{ model: '기존 차량' }, { fuel: '경유' }, { efficiency: 12 }, { rate: 1780 }]) {
    const row = Object.freeze({ ...rider('one'), ...saved, mode: '기차' });
    assert.deepEqual(transportChange(row, '자차', cars[0][0], noQuote), { mode: '자차' });
  }
});

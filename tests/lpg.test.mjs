import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLpg } from '../src/lib/lpg.ts';

const report = '자동차충전소 평균 판매가격 결과 : 기간, 자동차부탄 등을 확인 할 수 있습니다 ' +
  '기간 자동차부탄 (원/ℓ) 26년12월26일 1177.96 26년12월27일 1177.97 전일대비 0.01';

test('전국 자동차부탄 표의 마지막 날짜와 리터당 가격을 읽는다', () => {
  assert.deepEqual(parseLpg(report), { lpg: 1177.97, lpgDate: '2026년12월27일' });
  const formatted = report.replace('26년12월27일 1177.97', '2026년 12월 27일\n1,177.97');
  assert.deepEqual(parseLpg(formatted), parseLpg(report));
});

test('일반부탄이나 다른 용도·단위의 LPG 자료는 제외한다', () => {
  for (const other of ['일반부탄 (원/ℓ)', '자동차부탄 (원/kg)', '일반프로판 (원/kg)']) {
    assert.equal(parseLpg(report.replace('자동차부탄 (원/ℓ)', other)), undefined);
  }
  assert.equal(parseLpg(report.replace('자동차충전소', 'LPG용기충전소')), undefined);
});

test('조회 실패나 당일 자료 오류 시 이전 가격으로 대체하지 않는다', () => {
  assert.equal(parseLpg(''), undefined);
  assert.equal(parseLpg(report.replace('26년12월27일', '26년02월30일')), undefined);
  for (const invalid of ['-', '0', '100', '10000', '1.177,97', '']) {
    assert.equal(parseLpg(report.replace('1177.97', invalid)), undefined);
  }
});

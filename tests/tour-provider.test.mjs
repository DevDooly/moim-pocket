import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { getTourCatalog, checkTourKey } from '../src/lib/tour-provider.ts';

const key = 'test-only+/=';
const raw = {
  contentid: '1234', lclsSystm3: 'VE030100', contenttypeid: '12', title: '가상&nbsp; 관광지',
  addr1: '강원특별자치도 춘천시 가상로 1', mapx: '127.74', mapy: '37.87', firstimage: 'ignored',
};
const place = {
  id: '1234', category: 'VE030100', spot: '가상 관광지', city: '강원 춘천시',
  address: raw.addr1, lng: 127.74, lat: 37.87,
};
const page = (pageNo, totalCount, item, numOfRows = 2) => Response.json({
  response: {
    header: { resultCode: '0000' },
    body: { items: { item }, numOfRows, pageNo, totalCount },
  },
});

async function setup(t, fetch) {
  const dir = await mkdtemp(join(tmpdir(), 'moim-tour-test-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const file = join(dir, 'tour-catalog-v2.json');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    calls.push({ url, init });
    return fetch(Number(url.searchParams.get('pageNo')));
  });
  const read = (token = key) => getTourCatalog(token, dir);
  async function until(ready, token) {
    for (let i = 0; i < 200; i++) {
      const result = await read(token);
      if (ready(result)) return result;
      await delay(5);
    }
    assert.fail('관광지 목록 갱신 시간 초과');
  }
  return { file, dir, read, until, calls };
}

test('키가 없으면 외부 요청을 보내거나 캐시를 만들지 않는다', async t => {
  const { calls, read, dir } = await setup(t);
  assert.equal((await read('  ')).status, 'unconfigured');
  assert.equal(calls.length, 0);
  assert.deepEqual(await readdir(dir), []);
});

test('전국 관광지만 한 번씩 조회하고 마지막 페이지까지 읽기 전에는 부분 목록을 노출하지 않는다', async t => {
  let finishPage;
  const { read, calls, until, file } = await setup(t, n => {
    if (n === 1) return page(1, 3, [raw, { ...raw, contentid: '4444' }]);
    return new Promise(resolve => { finishPage = resolve; });
  });
  const token = encodeURIComponent(key);
  await Promise.all(Array.from({ length: 20 }, () => read(token)));
  const loading = await until(() => !!finishPage, token);
  assert.equal(loading.status, 'loading');
  assert.equal(loading.loaded, 2);
  assert.equal(loading.total, 3);
  assert.deepEqual(loading.places, []);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  finishPage(page(2, '3', { ...raw, contentid: 5678, addr1: '충청남도 보령시 가상로 2' }));
  const result = await until(r => r.status === 'ready', token);
  assert.deepEqual(result.places, [place, {
    ...place, id: '5678', city: '충남 보령시', address: '충청남도 보령시 가상로 2',
  }]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    updatedAt: result.updatedAt, places: result.places,
  });
  assert.equal(calls.length, 2);
  for (const [index, { url, init }] of calls.entries()) {
    assert.equal(url.origin + url.pathname, 'https://apis.data.go.kr/B551011/KorService2/areaBasedList2');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      serviceKey: key, MobileOS: 'ETC', MobileApp: 'MoimPocket', _type: 'json',
      contentTypeId: '12', arrange: 'A', numOfRows: '500', pageNo: String(index + 1),
    });
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
  }
});

test('중복 ID, 좌표 오류, 관광지 이외 분류, 주소 누락, 불필요한 필드를 제외한다', async t => {
  const rows = [raw, { ...raw, title: '중복 ID' }, null,
    { ...raw, contentid: 1, title: '좌표 없음', mapx: '' },
    { ...raw, contentid: 2, title: '음식점', contenttypeid: 39 },
    { ...raw, contentid: 3, title: '해외', mapy: 54 },
    { ...raw, contentid: 4, title: '주소 없음', addr1: '' }];
  const { until, calls, file } = await setup(t, () => page(1, rows.length, rows, 500));
  await writeFile(file, '{broken');
  const result = await until(r => r.status === 'ready');
  assert.deepEqual(result.places, [place]);
  assert.equal(calls[0].url.searchParams.get('serviceKey'), key);
});

test('하루 이내의 캐시를 재사용하고 외부 조회를 생략한다', async t => {
  const { file, read, calls } = await setup(t);
  await writeFile(file, JSON.stringify({ updatedAt: Date.now(), places: [place] }));
  assert.deepEqual((await read()).places, [place]);
  assert.equal(calls.length, 0);
});

test('재수집 중 일부 페이지가 실패하면 직전의 완전한 목록만 유지한다', async t => {
  const { file, read, calls, until } = await setup(t, n => n === 1
    ? page(1, 3, [{ ...raw, title: '새 관광지' }, raw])
    : new Response('gateway failure', { status: 502 }));
  const previous = { updatedAt: Date.now() - 86400001, places: [place] };
  await writeFile(file, JSON.stringify(previous));
  const during = await read();
  assert.equal(during.status, 'stale');
  assert.deepEqual(during.places, [place]);
  const result = await until(r => r.reason === 'temporary');
  assert.equal(result.status, 'stale');
  assert.deepEqual(result.places, [place]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), previous);
  assert.equal(calls.length, 2);
});

for (const [label, reason, response] of [
  ['인증 거부', 'auth', () => new Response(key, { status: 403 })],
  ['인증 거부 XML', 'auth', () => new Response('<returnReasonCode>30</returnReasonCode>')],
  ['사용량 한도', 'quota', () => Response.json({ response: { header: { resultCode: '22' } } })],
  ['시간 초과', 'temporary', () => { throw new Error(key); }],
  ['분류 누락', 'temporary', () => page(1, 1, [{ ...raw, lclsSystm3: '' }])],
  ['페이지 누락', 'temporary', () => page(1, 3, [raw])],
  ['페이지 반복', 'temporary', () => page(1, 3, [raw, raw])],
  ['결과 없음', 'temporary', () => page(1, 0, [])],
]) {
  test(label + ' 시 키와 원문을 노출하지 않고 재시도를 제한한다', async t => {
    const { until, read, dir, calls } = await setup(t, response);
    const result = await until(r => r.status === 'error');
    assert.equal(result.reason, reason);
    assert.deepEqual(result.places, []);
    assert.ok(!JSON.stringify(result).includes(key));
    const count = calls.length;
    await read();
    assert.equal(calls.length, count);
    assert.deepEqual(await readdir(dir), []);
  });
}

test('인증 거부 직후 새 키가 설정되면 즉시 갱신한다', async t => {
  const { until, calls } = await setup(t, () => calls.length === 1
    ? new Response('blocked', { status: 401 }) : page(1, 1, [raw]));
  await until(r => r.status === 'error');
  const result = await until(r => r.status === 'ready', 'updated-key');
  assert.deepEqual(result.places, [place]);
  assert.equal(calls.length, 2);
});

test('총무가 등록하는 키는 한 건으로 검증하며 실패 응답을 그대로 반환하지 않는다', async t => {
  const { calls } = await setup(t, () => calls.length === 1
    ? page(1, 100, [raw], 1) : new Response(key, { status: 403 }));
  assert.equal(await checkTourKey(encodeURIComponent(key)), null);
  assert.equal(calls[0].url.searchParams.get('numOfRows'), '1');
  assert.equal(await checkTourKey('invalid'), 'auth');
  assert.equal(calls.length, 2);
});

test('통합 시도 주소의 광주 자치구와 전남 시군을 구별하며 원문을 보존한다', async t => {
  const list = ['서구', '광산구', '북구', '동구', '남구', '여수시', '신안군'];
  const rows = list.map((district, i) => ({
    ...raw, contentid: i + 1, addr1: '전남광주통합특별시 ' + district + ' 가상로 1',
  }));
  const { until } = await setup(t, () => page(1, rows.length, rows, 500));
  const catalog = await until(r => r.status === 'ready');
  assert.deepEqual(catalog.places.map(p => p.city),
    ['광주 서구', '광주 광산구', '광주 북구', '광주 동구', '광주 남구', '전남 여수시', '전남 신안군']);
  assert.deepEqual(catalog.places.map(p => p.address), rows.map(r => r.addr1));
});

test('이미 내려받은 광주 명소는 재수집 없이 표시 지역을 고친다', async t => {
  const { file, read, calls } = await setup(t);
  const cached = { ...place, city: '전남 서구', address: '전남광주통합특별시 서구 가상로 1' };
  await writeFile(file, JSON.stringify({ updatedAt: Date.now(), places: [cached] }));
  assert.deepEqual((await read()).places, [{ ...cached, city: '광주 서구' }]);
  assert.equal(calls.length, 0);
});

// 한국에너지공단 수송통합운영시스템 > 자동차 표시연비 검색 > 엑셀 다운로드와 동일한 공개 데이터.
// Run explicitly with Node 22+ to refresh the checked-in, offline snapshot.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { vehicleFamily } from './vehicle-models.mjs';

const source = 'https://min24.energy.or.kr/trans_hp/AHP/HP_03/HP_03_01_010.do';
async function download() {
  const res = await fetch(source, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw Error('자동차 표시연비 검색 ' + res.status);
  const html = await res.text();
  const token = html.match(/name="_csrf"\s+content="([^"]+)"/)?.[1];
  assert(token, '공단 검색 양식을 확인하세요.');
  const result = await fetch(new URL('/trans_hp/cmn/AHP_L.do', source), {
    method: 'POST',
    headers: {
      referer: source,
      cookie: res.headers.getSetCookie().map(v => v.split(';')[0]).join('; '),
      'X-CSRF-TOKEN': token,
    },
    body: new URLSearchParams({
      P_PKG_AREA: 'AHP', P_PKG_NM: 'AHP_03_01_010_L', P_S_OPEN_DT: '', P_E_OPEN_DT: '', P_MODL_NM: '',
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!result.ok) throw Error('검색 응답 ' + result.status);
  return result.json();
}

const { list } = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')) : await download();
assert(list.length >= 4000, '불완전한 목록입니다. 원본을 확인하세요.');
const seen = new Set();
const rows = list.map(r => {
  const id = String(r.RECP_NO);
  assert(/^\d{9}$/.test(id) && !seen.has(id), '신고번호 확인 필요');
  seen.add(id);
  const name = r.MODL_NM.replace(/[A-Z0-9]{17}/g, '').replace(/[_\s]+/g, ' ').trim();
  const [make, family] = vehicleFamily(r.COMP_NM.trim(), name);
  const release = Number(r.OPEN_YY);
  // OPEN_YY is the launch year. Only an explicit MY in the name identifies a model year.
  const my = name.match(/(?:20)?(\d{2})\s*MY|MY\s*(?:20)?(\d{2})/i);
  const year = my ? 2000 + Number(my[1] || my[2]) : 0;
  const fuel = r.FUEL_KIND_NM === '휘발유' ? '보통휘발유' : r.FUEL_KIND_NM;
  const phev = fuel === '전기+휘발유';
  assert(make && family && name && release >= 1990 && release <= 2100 && (!year || Math.abs(year-release) <= 6), name);
  assert(['보통휘발유', '경유', '전기', 'LPG', '수소', '전기+휘발유'].includes(fuel), fuel);
  assert(r.TOTAL_MILEAGE > 0 && (!phev || (r.TOTAL_CS_MILEAGE > 0 && r.TOTAL_CD_MILEAGE > 0)), name);
  const wheel = r.FRONT_TIRE_SIZE?.match(/R(\d{2})/i)?.[1];
  const tags = [
    (r.GRD_NM === '경형' || r.GRD_NM === '초소형') && r.GRD_NM,
    r.CAR_TYPE_NM === '하이브리드' && '하이브리드',
    r.GEAR_FORM_NM !== '없음' && r.GEAR_FORM_NM,
    r.RUN_GB_NM, wheel && wheel + '인치', r.MAN_NUMB && r.MAN_NUMB + '인승', r.CAR_WGT + 'kg',
  ].filter(Boolean).filter(t => !name.includes(t)).join(' · ');
  return [id, make, family, name, release, year, fuel, r.TOTAL_MILEAGE, tags,
    ...(phev ? [r.TOTAL_CS_MILEAGE, r.TOTAL_CD_MILEAGE] : [])];
});
rows.sort((a,b) => b[4] - a[4] || b[0].localeCompare(a[0]));
const out = new URL('../src/lib/vehicle-catalog.json', import.meta.url);
await writeFile(out, '[\n' + rows.map(row => JSON.stringify(row)).join(',\n') + '\n]\n');
console.log('한국에너지공단', source, rows.length, 'specs,', new Set(rows.map(r => r[1])).size,
  'brands,', new Set(rows.map(r => r[1] + '/' + r[2])).size, 'models,', rows.filter(r => r[5]).length, 'explicit MY');

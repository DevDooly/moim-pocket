// Source: 한국관광공사 국문 관광정보 서비스 (TourAPI)
// https://www.data.go.kr/data/15101578/openapi.do
// Run with Node >=22.18 and a complete public TourAPI catalog from the main app.
import { readFile, writeFile } from 'node:fs/promises';
import { recommendationPlace } from '../src/lib/tour-themes.ts';

if (!process.argv[2]) throw new Error('사용법: node demo/refresh-tour.mjs <tour-catalog-v2.json 경로>');
const { updatedAt, places } = JSON.parse(await readFile(process.argv[2], 'utf8'));
if (!Number.isSafeInteger(updatedAt) || !Array.isArray(places)) throw new Error('TourAPI 목록 형식을 확인하세요.');

// Export only public attraction fields. The demo never needs an API key or the original cache.
const curated = [];
for (const { id, city, spot, address, lat, lng, category } of places) {
  if (!/^\d+$/.test(id) || ![city, spot, address].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('잘못된 관광지 항목이 있습니다.');
  const place = recommendationPlace({ id, city, spot, address, lat, lng, category });
  if (place) curated.push(JSON.stringify(place));
}
if (!curated.length) throw new Error('추천 가능한 관광지가 없습니다.');
const json = `{"updatedAt":${updatedAt},"places":[\n${curated.join(',\n')}\n]}\n`;
await writeFile(new URL('./overrides/lib/attractions.json', import.meta.url), json);
console.log(`데모 관광지 ${curated.length}곳을 저장했습니다.`);

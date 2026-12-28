import { normalizeTourRegion } from './tour-region.mjs';

// Approximate city centres for local-only matching. Never use these for reimbursement.
const centres: Record<string, [number, number]> = {
  서울: [37.57, 126.98],
  인천: [37.46, 126.71],
  부산: [35.18, 129.08],
  대구: [35.87, 128.6],
  대전: [36.35, 127.38],
  광주: [35.16, 126.85],
  울산: [35.54, 129.31],
  세종: [36.48, 127.29],
  제주: [33.5, 126.53],
  서귀포: [33.25, 126.56],
  수원: [37.26, 127.03],
  용인: [37.24, 127.18],
  화성: [37.2, 126.83],
  평택: [36.99, 127.11],
  성남: [37.42, 127.13],
  안양: [37.39, 126.95],
  고양: [37.66, 126.83],
  김포: [37.62, 126.72],
  파주: [37.76, 126.78],
  부천: [37.5, 126.77],
  의정부: [37.74, 127.03],
  남양주: [37.64, 127.22],
  구리: [37.59, 127.13],
  하남: [37.54, 127.21],
  안산: [37.32, 126.83],
  광명: [37.48, 126.86],
  군포: [37.36, 126.94],
  의왕: [37.34, 126.97],
  시흥: [37.38, 126.8],
  과천: [37.43, 126.99],
  오산: [37.15, 127.08],
  '경기 광주': [37.43, 127.26],
  이천: [37.27, 127.44],
  안성: [37.01, 127.28],
  양주: [37.79, 127.05],
  포천: [37.89, 127.2],
  동두천: [37.9, 127.06],
  연천: [38.1, 127.08],
  여주: [37.3, 127.64],
  양평: [37.49, 127.49],
  가평: [37.83, 127.51],
  원주: [37.34, 127.92],
  춘천: [37.88, 127.73],
  강릉: [37.75, 128.88],
  속초: [38.21, 128.59],
  홍천: [37.7, 127.89],
  양양: [38.08, 128.62],
  평창: [37.37, 128.39],
  동해: [37.52, 129.11],
  삼척: [37.45, 129.17],
  정선: [37.38, 128.66],
  영월: [37.18, 128.46],
  청주: [36.64, 127.49],
  충주: [36.99, 127.93],
  제천: [37.13, 128.19],
  단양: [36.98, 128.37],
  천안: [36.82, 127.11],
  아산: [36.79, 127],
  보령: [36.33, 126.61],
  논산: [36.19, 127.1],
  공주: [36.45, 127.12],
  부여: [36.28, 126.91],
  서산: [36.78, 126.45],
  당진: [36.89, 126.65],
  태안: [36.75, 126.3],
  전주: [35.82, 127.15],
  군산: [35.97, 126.74],
  익산: [35.95, 126.96],
  남원: [35.42, 127.39],
  무주: [36.01, 127.66],
  담양: [35.32, 126.99],
  목포: [34.81, 126.39],
  나주: [35.02, 126.71],
  여수: [34.76, 127.66],
  순천: [34.95, 127.49],
  광양: [34.94, 127.7],
  경주: [35.86, 129.22],
  구미: [36.12, 128.34],
  포항: [36.02, 129.34],
  김천: [36.14, 128.11],
  문경: [36.59, 128.19],
  안동: [36.57, 128.73],
  영주: [36.81, 128.62],
  경산: [35.83, 128.74],
  창원: [35.23, 128.68],
  진주: [35.18, 128.11],
  김해: [35.23, 128.89],
  양산: [35.34, 129.04],
  거제: [34.88, 128.62],
  통영: [34.85, 128.43],
  남해: [34.84, 127.89],
  밀양: [35.5, 128.75],
};
const spots: Record<string, string> = {
  가평: '자라섬',
  양평: '두물머리',
  파주: '헤이리 예술마을',
  수원: '화성행궁',
  인천: '월미도',
  서울: '북촌 한옥마을',
  춘천: '의암호',
  강릉: '경포해변',
  속초: '영금정',
  원주: '소금산',
  평창: '대관령 양떼목장',
  양양: '낙산사',
  제천: '청풍호',
  단양: '도담삼봉',
  충주: '탄금대',
  천안: '독립기념관',
  공주: '공산성',
  부여: '궁남지',
  대전: '한밭수목원',
  태안: '꽃지해수욕장',
  보령: '대천해수욕장',
  전주: '한옥마을',
  군산: '선유도',
  무주: '덕유산',
  담양: '죽녹원',
  남원: '광한루원',
  목포: '유달산',
  순천: '순천만',
  여수: '오동도',
  경주: '황리단길',
  문경: '문경새재',
  안동: '하회마을',
  부산: '광안리',
  통영: '동피랑',
  거제: '바람의 언덕',
  남해: '독일마을',
  포항: '영일대',
  제주: '용두암',
  서귀포: '정방폭포',
};
export const defaultPlaceCount = Object.keys(spots).length;
export const regions = Object.keys(centres).sort((a, b) => a.localeCompare(b, 'ko'));

// Recommendation polls used the full label before a poll type was stored.
const recommendedPlaces = new Map(Object.entries(spots).map(([city, spot]) => [city + ' ' + spot, { city, spot }]));
export function recommendedPlace(text: string) {
  return recommendedPlaces.get(text.trim().replace(/\s+/g, ' '));
}

export function region(address: string) {
  const text = normalizeTourRegion(address.trim().replace(/^\(\d{5}\)\s*/, ''));
  if (/^경기(?:도)?\s*광주/.test(text)) return '경기 광주';
  if (/^제주.*서귀포/.test(text)) return '서귀포';
  const first = regions.find((r) => text.startsWith(r));
  if (first) return first;
  return (
    regions.find((r) =>
      text
        .split(/\s+/)
        .slice(0, 2)
        .some((token) => [r, r + '시', r + '군'].includes(token)),
    ) || ''
  );
}

export type OriginPoint = { lat: number; lng: number; label: string };

function unvisited(history: string[]) {
  return Object.entries(spots)
    .filter(([city, spot]) => !history.some((h) => h.includes(city) || h.includes(spot)));
}

export function nationalSuggestions(history: string[]) {
  // Show a range of regions without inventing a departure point or distance.
  const available = unvisited(history);
  const count = Math.min(available.length, 6);
  return Array.from({ length: count }, (_, i) => {
    const [city, spot] = available[Math.floor(i * available.length / count)];
    return { city, spot };
  });
}

function pickOne<T>(options: T[], rng: () => number) {
  return options[Math.min(options.length - 1, Math.floor(rng() * options.length))];
}

// Each draw removes its entire locality. Only reuse a previous pick after fresh options run out.
function drawSix<T>(available: T[], seen: (item: T) => boolean, district: (item: T) => string, rng = Math.random) {
  let pool = available.map(item => ({ item, key: district(item), seen: seen(item) }));
  const picks: T[] = [];
  while (pool.length && picks.length < 6) {
    const fresh = pool.filter(entry => !entry.seen);
    const pick = pickOne(fresh.length ? fresh : pool, rng);
    picks.push(pick.item);
    pool = pool.filter(entry => entry.key !== pick.key);
  }
  return picks;
}

export function randomSuggestions(history: string[], previousCities: string[] = []) {
  return drawSix(unvisited(history), ([city]) => previousCities.includes(city), ([city]) => city)
    .map(([city, spot]) => ({ city, spot }));
}

function originPoints(origins: (string | OriginPoint)[]) {
  const points: [number, number][] = [];
  for (const origin of origins) {
    if (typeof origin === 'string') {
      const city = Array.isArray(centres[origin]) ? origin : region(origin);
      if (city) points.push(centres[city]);
    } else if (validCoordinates(origin)) {
      points.push([origin.lat, origin.lng]);
    }
  }
  return points;
}

export function suggest(origins: (string | OriginPoint)[], history: string[]) {
  const points = originPoints(origins);
  if (!points.length) return [];
  return unvisited(history)
    .map(([city, spot]) => {
      const [lat, lng] = centres[city];
      const distances = points.map(([a, b]) =>
        Math.hypot((lat - a) * 111, (lng - b) * 111 * Math.cos(((a + lat) * Math.PI) / 360)),
      );
      const average = Math.round(distances.reduce((a, b) => a + b, 0) / points.length);
      const max = Math.round(Math.max(...distances));
      return { city, spot, average, max, score: average + max };
    })
    .filter((p) => p.max > 10)
    .sort((a, b) => a.score - b.score)
    .slice(0, 6);
}

export type TourPlace = {
  id: string; city: string; spot: string; address: string; lat: number; lng: number; theme?: string;
};

function validCoordinates({ lat, lng }: { lat: number; lng: number }) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

const shortProvince: Record<string, string> = {
  서울특별시: '서울', 세종특별자치시: '세종', 경기도: '경기',
  강원도: '강원', 강원특별자치도: '강원', 제주도: '제주', 제주특별자치도: '제주',
  충청북도: '충북', 충청남도: '충남', 경상북도: '경북', 경상남도: '경남',
  전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남',
};

function shortArea(text: string) {
  const shortened = text.trim().replace(/^\(\d{5}\)\s*/, '')
    .replace(/^[가-힣]+(?=\s|$)/, word => shortProvince[word] ?? word.replace(/광역시$/, ''));
  return normalizeTourRegion(shortened);
}

// Municipal districts of the same city (e.g. 수원시) stay together. Metropolitan
// districts (e.g. 서울 종로구) are separate. Never treat a road name as a district.
export function districtKey({ city }: Pick<TourPlace, 'city'>) {
  const [province, district] = shortArea(city).split(/\s+/, 2);
  if (province === '세종' || province === '세종시') return '세종';
  return district && /[시군구]$/.test(district) ? province + ' ' + district : province;
}

function historyKey(text: string) {
  return shortArea(text).replace(/[\s·]/g, '').toLowerCase();
}

function tourCandidates(places: TourPlace[], history: string[]) {
  const visited = new Set(history.map(historyKey).filter(Boolean));
  const ids = new Set<string>();
  const labels = new Set<string>();
  return places.filter(place => {
    if (!place.id || !place.city?.trim() || !place.spot?.trim() || !validCoordinates(place) || ids.has(place.id)) return false;
    const label = (place.city + ' ' + place.spot).replace(/\s+/g, ' ').trim();
    if (labels.has(label)) return false;
    ids.add(place.id);
    labels.add(label);
    if (!visited.size) return true;

    // Match whole labels and addresses. A visit to one spot shouldn't hide its entire city.
    const area = normalizeTourRegion(place.city);
    const [province, district] = area.split(/\s+/);
    // TourAPI city names are already abbreviated by the provider. Keep the
    // title itself intact, including any province name that is part of it.
    const location = area.replace(/\s+/g, '');
    const spot = place.spot.replace(/[\s·]/g, '').toLowerCase();
    if (visited.has(spot) || visited.has(historyKey(place.address)) || visited.has(location) ||
        visited.has(location + spot) || visited.has(province + spot)) return false;
    // Older schedules used names such as '춘천 의암호' without a province or city suffix.
    if (district) {
      const city = district.replace(/[시군]$/, '');
      if (visited.has(district + spot) || (city !== '광주' && visited.has(city + spot)) ||
          visited.has(province + city + spot)) return false;
      if (/[시군]$/.test(district) && (visited.has(district) || (city !== '광주' && visited.has(city)))) return false;
    }
    return true;
  });
}

const radians = Math.PI / 180;
function distanceKm(place: TourPlace, lat: number, lng: number) {
  const h = Math.sin((place.lat - lat) * radians / 2) ** 2 +
    Math.cos(lat * radians) * Math.cos(place.lat * radians) * Math.sin((place.lng - lng) * radians / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}

type Distance = { place: TourPlace; average: number; max: number };
const byDistance = (a: Distance, b: Distance) => a.average - b.average || a.max - b.max;
const withDistance = ({ place, average, max }: Distance) => ({
  ...place, average: Math.round(average * 10) / 10, max: Math.round(max * 10) / 10,
});

function rankedTour(places: TourPlace[], origins: (string | OriginPoint)[], history: string[]) {
  const points = originPoints(origins);
  if (!points.length) return [];
  return tourCandidates(places, history)
    .map(place => {
      let sum = 0, max = 0;
      for (const [lat, lng] of points) {
        const km = distanceKm(place, lat, lng);
        sum += km;
        max = Math.max(max, km);
      }
      return { place, average: sum / points.length, max };
    })
    .sort(byDistance);
}

export function suggestTour(places: TourPlace[], origins: (string | OriginPoint)[], history: string[]) {
  return rankedTour(places, origins, history).slice(0, 6).map(withDistance);
}

export function groupTour(
  places: TourPlace[], origins: (string | OriginPoint)[], history: string[],
  previousIds: string[] = [], rng = Math.random,
) {
  // Keep the 12 nearest localities. A distant attraction shouldn't qualify
  // just because it shares a large county with a much closer one.
  const maxDistricts = 12, extraKm = 12;
  const nearby = new Map<string, Distance[]>();
  let cutoff = Infinity;
  for (const entry of rankedTour(places, origins, history)) {
    if (entry.average > cutoff) break;
    const key = districtKey(entry.place);
    const options = nearby.get(key);
    if (options) {
      if (entry.average <= options[0].average + extraKm) options.push(entry);
    } else if (nearby.size < maxDistricts) {
      nearby.set(key, [entry]);
      if (nearby.size === maxDistricts) cutoff = entry.average + extraKm;
    }
  }

  const previous = new Set(previousIds);
  const groups = [...nearby.values()].map(options => {
    const fresh = options.filter(item => !previous.has(item.place.id));
    return fresh.length ? fresh : options;
  }).sort((a, b) => byDistance(a[0], b[0]));

  // Squaring the draw gives nearer ranks more chances without fixing the top six.
  const selected = drawSix(groups, group => previous.has(group[0].place.id),
    group => districtKey(group[0].place), () => rng() ** 2);
  return selected.map(group => pickOne(group, rng)).sort(byDistance).map(withDistance);
}

// Without an origin, spread the examples geographically, independent of catalogue ordering by name.
export function nationalTour(places: TourPlace[], history: string[]) {
  const pool = tourCandidates(places, history);
  const districts = pool.map(districtKey);
  const picks: TourPlace[] = [];
  const nearest = pool.map(() => Infinity);
  let next = pool.length ? 0 : -1;
  while (next >= 0 && picks.length < 6) {
    const pick = pool[next];
    const district = districts[next];
    picks.push(pick);
    next = -1;
    for (let i = 0; i < pool.length; i++) {
      if (districts[i] === district) nearest[i] = -1;
      if (nearest[i] < 0) continue;
      nearest[i] = Math.min(nearest[i], distanceKm(pool[i], pick.lat, pick.lng));
      if (next < 0 || nearest[i] > nearest[next]) next = i;
    }
  }
  return picks;
}

export function drawTour(places: TourPlace[], history: string[], previousIds: string[] = []) {
  const previous = new Set(previousIds);
  const pool = tourCandidates(places, history);
  const items = drawSix(pool, place => previous.has(place.id), districtKey);
  return { items, total: pool.length };
}

export function randomTour(places: TourPlace[], history: string[], previousIds: string[] = []) {
  return drawTour(places, history, previousIds).items;
}

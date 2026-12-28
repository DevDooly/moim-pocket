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
export const regions = Object.keys(centres).sort((a, b) => a.localeCompare(b, 'ko'));

// Recommendation polls used the full label before a poll type was stored.
const recommendedPlaces = new Map(Object.entries(spots).map(([city, spot]) => [city + ' ' + spot, { city, spot }]));
export function recommendedPlace(text: string) {
  return recommendedPlaces.get(text.trim().replace(/\s+/g, ' '));
}
export function region(address: string) {
  const text = address.trim().replace(/^\(\d{5}\)\s*/, '');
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

// Use the whole domestic catalogue, independent of distance or departure data.
export function randomSuggestions(history: string[], previousCities: string[] = []) {
  const available = unvisited(history);
  const fresh = available.filter(([city]) => !previousCities.includes(city));
  const repeat = available.filter(([city]) => previousCities.includes(city));
  return Array.from({ length: Math.min(6, available.length) }, () => {
    // Draw without replacement. Only repeat a city when fewer than six new ones remain.
    const pool = fresh.length ? fresh : repeat;
    const [[city, spot]] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    return { city, spot };
  });
}

export function suggest(origins: (string | OriginPoint)[], history: string[]) {
  const points: [number, number][] = [];
  for (const origin of origins) {
    if (typeof origin === 'string') {
      if (Array.isArray(centres[origin])) points.push(centres[origin]);
    } else if (Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
      points.push([origin.lat, origin.lng]);
    }
  }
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

import { normalizeTourRegion } from './tour-region.mjs';

export type Destination = {
  city: string;
  spot: string;
  id?: string;
  address?: string;
  lat?: number;
  lng?: number;
};
type Candidate = { address: string; building: string; attraction?: boolean; road?: string; lot?: string };
export type AddressMatch = { address: string; candidates: Candidate[]; source?: 'tour' };

// Broad landmarks and unnumbered attractions need a named, searchable arrival point.
// Addresses still come from the map at selection time.
const arrivals: Record<string, string> = {
  '춘천 의암호': '의암호 스카이워크',
  '원주 소금산': '소금산그랜드밸리',
  '포항 영일대': '영일대 전망대',
  '제천 청풍호': '청풍호 전망대',
  '군산 선유도': '선유도해수욕장',
  '순천 순천만': '순천만습지',
  '제주 용두암': '용두암 공영주차장',
  '서귀포 정방폭포': '정방폭포 매표소',
};

export function arrivalSpot({ city, spot }: Destination) {
  return arrivals[city + ' ' + spot] ?? spot;
}

// Match the attraction itself, never just the first result near it.
const aliases: Record<string, string[]> = {
  광안리: ['광안리해수욕장'],
  경포해변: ['경포해수욕장'],
  동피랑: ['동피랑벽화마을', '동피랑마을'],
  영일대: ['영일대해수욕장'],
  덕유산: ['덕유산국립공원'],
  문경새재: ['문경새재도립공원'],
  순천만: ['순천만습지'],
  탄금대: ['탄금대공원'],
  소금산: ['소금산그랜드밸리'],
};

function sameCity(address: string, city: string) {
  const [first, second] = address.split(/\s+/);
  if (city === '제주') return second === '제주시' || first === '제주시';
  if (city === '경기 광주') return /^경기(도)?$/.test(first) && second === '광주시';
  if (city === '광주') return first === '광주' || first === '광주광역시';
  return [city, city + '시', city + '군', city + '특별시', city + '광역시'].includes(first) ||
    second === city + '시' || second === city + '군';
}

const compact = (name: string) => name.replace(/[\s·()（）-]/g, '');
const unrelated = /주차|정류장|정류소|축제|페스티벌|행사|공연|콘서트|마라톤|박람회|매표소|화장실|편의점|카페|펜션|맛집|식당/;

export function matchDestination({ city, spot }: Destination, results: Candidate[]) {
  const short = compact(arrivalSpot({ city, spot }));
  const names = Array.from(new Set([short, ...(aliases[compact(spot)] ?? []), compact(spot)]));
  const prefixes = ['', city, city + '시', city + '군'].map(compact);
  const ranked: (Candidate & { rank: number })[] = [];
  for (const item of results) {
    if (typeof item?.address !== 'string' || typeof item.building !== 'string') continue;
    const address = item.address.trim();
    if (!address || address.length > 250 || !sameCity(address, city)) continue;
    const building = item.building.trim();
    const name = compact(building);
    if ((unrelated.test(name) && name !== short) || !names.some(n => name.includes(n))) continue;
    const match = names.findIndex(n => prefixes.some(prefix => name === prefix + n));
    const rank = match < 0 ? Infinity : match * 4 + (item.attraction ? 0 : 2) + Number(name !== names[match]);
    ranked.push({ address, building, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  const unique = ranked.filter((item, i) => ranked.findIndex(r => r.address === item.address) === i);
  const best = unique[0];
  if (best && Number.isFinite(best.rank) && best.rank !== unique[1]?.rank) {
    return { address: best.address, candidates: [] };
  }
  const candidates = unique.slice(0, 4).map(({ address, building }) => ({ address, building }));
  return { address: '', candidates };
}

export async function lookupPlaces(query: string, signal: AbortSignal, attraction = false): Promise<Candidate[]> {
  const response = await fetch('/api/profile/address', {
    method: 'POST', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, page: 1, ...(attraction && { purpose: 'attraction' }) }),
  });
  if (!response.ok) throw new Error('주소 조회 실패');
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('잘못된 주소 응답');
  return body.results;
}

// Match both the name and the road or lot. A city can have several equally
// named attractions, and Kakao often abbreviates the province in addresses.
function normalizedAddress(address: string) {
  return normalizeTourRegion(address).split(/[,（(]/, 1)[0].trim().replace(/\s+/g, ' ')
    .replace(/^(충청|전라|경상)(남|북)도 /, (_, province, direction) => province[0] + direction + ' ')
    .replace(/^([가-힣]{2})(?:특별자치[도시]|특별시|광역시|도|시) /, '$1 ');
}

function tourAddress(choice: Destination) {
  const address = choice.id && choice.address?.trim();
  return address && address.length <= 250 && !/[\p{Cc}\p{Cs}]|:\/\/|^(?:[a-z][\w+.-]*:|\/\/)/iu.test(address) ? address : '';
}

function matchTour(choice: Destination, address: string, results: Candidate[]): AddressMatch {
  const target = normalizedAddress(address);
  const matches = new Set<string>();
  for (const item of results) {
    if (!item?.address || item.address.length > 250 || !item.building ||
        compact(item.building) !== compact(choice.spot)) continue;
    const sameAddress = [item.address, item.road, item.lot].some(value => {
      if (!value) return false;
      const candidate = normalizedAddress(value);
      return candidate === target || (item.attraction && candidate.startsWith(target + ' '));
    });
    if (sameAddress) matches.add(item.address);
  }
  if (matches.size === 1) return { address: [...matches][0], candidates: [] };
  return { address, candidates: [], source: 'tour' };
}

export async function searchDestination(choice: Destination, signal: AbortSignal): Promise<AddressMatch> {
  const address = tourAddress(choice);
  const query = choice.city + ' ' + arrivalSpot(choice);
  if (address && query.length > 100) return { address, candidates: [], source: 'tour' };
  try {
    const results = await lookupPlaces(query, signal, true);
    return address ? matchTour(choice, address, results) : matchDestination(choice, results);
  } catch (error) {
    if (signal.aborted || !address) throw error;
    return { address, candidates: [], source: 'tour' };
  }
}

// Poll options retain only their public labels. Restore an exact nationwide
// catalog entry before treating a winner as a user-supplied place name.
export async function lookupTour(query: string, signal: AbortSignal): Promise<Destination | undefined> {
  query = normalizeTourRegion(query);
  if (!/^(서울|경기|인천|부산|대구|대전|광주|울산|세종|제주|강원|충북|충남|전북|전남|경북|경남) ./.test(query))
    return;
  try {
    const response = await fetch('/api/recommend/tour', {
      method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place: query }),
    });
    if (!response.ok) return;
    const choice = (await response.json())?.place;
    if (choice && choice.city + ' ' + choice.spot === query && tourAddress(choice)) return choice;
  } catch (error) {
    if (signal.aborted) throw error;
    // A temporary catalog failure should not block a free-text map search.
  }
}

export function addressFilledMessage(label: string, source?: 'tour') {
  return source === 'tour'
    ? '한국관광공사에 등록된 주소를 채웠어요. 도착 지점을 확인하고 필요하면 수정해 주세요.'
    : `카카오맵에서 ${label} 주소를 채웠어요. 도착 지점을 확인해 주세요.`;
}

// Free-text choices may be a building, a landmark or a numbered street. A
// partial match or two places with the same name require a selection.
export function matchPollPlace(query: string, results: Candidate[]) {
  const name = compact(query);
  const options = results.filter(item => typeof item?.address === 'string' && !!item.address.trim()
    && item.address.length <= 250 && typeof item.building === 'string');
  const matches = options.filter(({ building, address }) => {
    const place = compact(building);
    if (name === place || name === compact(address)) return true;
    if (!place || !name.endsWith(place)) return false;
    const area = name.slice(0, -place.length);
    return area.length >= 2 && address.split(/\s+/).slice(0, 2).some(word =>
      [area, area + '시', area + '군', area + '광역시', area + '특별시'].includes(word));
  });
  if (matches.length === 1)
    return { address: matches[0].address, label: matches[0].building || query, candidates: [] };
  const candidates = (matches.length ? matches : options).slice(0, 4).map(({ address, building }) => ({ address, building }));
  return { address: '', label: query, candidates };
}

import { env } from 'cloudflare:workers';
import { AddressSearchError, addressInput, searchTerm } from './address-search';
import { addressBase, RoadError } from './road-provider';
import { queryFor } from './recommendation-origin';
import { travelPrices as directPrices } from './travel-prices';
import type { TravelRequest } from './travel-request';

type Search = typeof import('./address-search').searchAddresses;
type Distance = typeof import('./road-provider').getRoadDistance;
type Origins = typeof import('./recommendation-origin').recommendationOrigins;

export function roadsEnabled() {
  return !!env.TRAVEL;
}

export async function lookup<T>(input: TravelRequest, ErrorType: typeof RoadError = RoadError): Promise<T> {
  const result = await env.TRAVEL?.lookup(input).catch(() => null);
  if (!result) throw new ErrorType(503, '여행 정보를 조회할 수 없습니다. 잠시 후 다시 시도해 주세요.');
  if (result.status !== 200) {
    const message = (result.value as { error?: string })?.error;
    throw new ErrorType(result.status, message || '여행 조회에 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return result.value as T;
}

export const searchAddresses: Search = async body => {
  const parsed = addressInput.safeParse(body);
  if (!parsed.success) throw new AddressSearchError(400, '도로명, 지번 또는 건물명을 확인해 주세요.');
  const input = { ...parsed.data, query: searchTerm(parsed.data.query) };
  return lookup<Awaited<ReturnType<Search>>>({ action: 'address', input }, AddressSearchError);
};

export const getRoadDistance: Distance = async (home, destination, waypoints = [], tollClass) => {
  const origin = addressBase(home);
  if (!origin) throw new RoadError(422, '집 주소에 도로명과 건물번호 또는 지번을 입력하세요.');
  const place = (text: string) => addressBase(text) || text.trim();
  return lookup<Awaited<ReturnType<Distance>>>({
    action: 'road', origin, destination: place(destination), waypoints: waypoints.map(place), tollClass,
  });
};

// The shared provider gets only the building-level queries. Resolve indexes back
// to demo member IDs here, without sending IDs, contacts or sessions upstream.
export const recommendationOrigins: Origins = async (members, canRequest) => {
  const pending = members.flatMap(({ id, contact }) => {
    if (!contact?.address || contact.region.trim()) return [];
    const address = queryFor(contact.address);
    return address ? [{ id, address }] : [];
  });
  const addresses = [...new Set(pending.map(item => item.address))];
  if (!addresses.length || addresses.length > 20 || !canRequest()) return [];
  const points = await lookup<{ index: number; lat: number; lng: number; label: string }[]>({
    action: 'origins', addresses,
  });
  return pending.flatMap(({ id, address }) => {
    const point = points.find(p => addresses[p.index] === address);
    return point ? [{ memberId: id, lat: point.lat, lng: point.lng, label: point.label }] : [];
  });
};

export function travelPrices() {
  return lookup<Awaited<ReturnType<typeof directPrices>>>({ action: 'prices' }).catch(() => directPrices());
}

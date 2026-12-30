import { NextRequest } from 'next/server';
import { allowAttempt, forbidden, isLive, matchesCode, privateJson } from '@/lib/admin';
import { AddressSearchError } from '@/lib/address-search';
import { RoadError } from '@/lib/road-provider';
import { travelRequest } from '@/lib/travel-request';
import { getRoadDistance, recommendationOrigins, searchAddresses, travelPrices } from '@/lib/travel-services';
import { pollAttraction, tourCatalog } from '@/lib/tour-catalog';

// Restricted to the private Worker entrypoint. This handler has no member or session queries.
export async function POST(req: NextRequest) {
  const token = process.env.MOIM_TRAVEL_TOKEN;
  if (!isLive(req) || !token || token.length < 32 || !matchesCode(req.headers.get('x-moim-travel'), token)
    || req.headers.has('cookie') || req.nextUrl.search || req.headers.get('content-type') !== 'application/json') {
    return forbidden();
  }
  const result = travelRequest.safeParse(await req.json().catch(() => null));
  if (!result.success) return privateJson({ error: '여행 조회 요청을 확인해 주세요.' }, 400);
  const cmd = result.data;
  // A separate quota keeps the shared demo from monopolizing the provider.
  const limit = { road: 30, address: 90, origins: 30, catalog: 120, attraction: 90, prices: 45 };
  const limited = () => privateJson({ error: '데모 조회가 많습니다. 잠시 후 다시 시도해 주세요.' }, 429);
  if (!allowAttempt('demo-travel:' + cmd.action, limit[cmd.action], 60_000)) return limited();
  try {
    switch (cmd.action) {
      case 'address':
        return privateJson(await searchAddresses(cmd.input));
      case 'road':
        if (!allowAttempt('demo-round-trips', 600, 86_400_000)) return limited();
        return privateJson(await getRoadDistance(cmd.origin, cmd.destination, cmd.waypoints, cmd.tollClass));
      case 'origins': {
        const inputs = cmd.addresses.map((address, i) => ({ id: String(i), contact: { address, region: '' } }));
        const origins = await recommendationOrigins(inputs, () =>
          !req.signal.aborted && allowAttempt('demo-geocodes', 100, 60_000));
        return privateJson(origins.map(({ memberId, ...point }) => ({ index: Number(memberId), ...point })));
      }
      case 'catalog':
        return privateJson(await tourCatalog());
      case 'attraction':
        return privateJson({ place: await pollAttraction(cmd.label) });
      case 'prices':
        return privateJson(await travelPrices());
    }
  } catch (error) {
    if (error instanceof AddressSearchError || error instanceof RoadError)
      return privateJson({ error: error.message }, error.status);
    return privateJson({ error: '여행 정보를 조회하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 502);
  }
}

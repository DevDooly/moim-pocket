import { NextRequest } from 'next/server';
import { allowAttempt, groupRequired, isGroupVerified, privateJson } from '@/lib/admin';
import { AddressSearchError } from '@/lib/address-search';
import { searchAddresses } from '@/lib/travel-services';

export async function POST(req: NextRequest) {
  // New members have a verified group session before creating a personal profile.
  if (!isGroupVerified(req)) return groupRequired();
  if (req.headers.get('sec-fetch-site') === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || ''))
    return privateJson({ error: '주소 검색 요청이 올바르지 않습니다.' }, 403);
  const session = req.cookies.get('moim_group')?.value;
  if (!allowAttempt('address:' + session, 20, 60_000) || !allowAttempt('address:all', 120, 60_000))
    return privateJson({ error: '주소 검색 요청이 많습니다. 잠시 후 다시 시도해주세요.' }, 429);

  try {
    return privateJson(await searchAddresses(await req.json().catch(() => null)));
  } catch (error) {
    if (error instanceof AddressSearchError) return privateJson({ error: error.message }, error.status);
    return privateJson({ error: '주소를 검색하지 못했습니다.' }, 502);
  }
}

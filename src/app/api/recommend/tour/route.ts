import type { NextRequest } from 'next/server';
import { identity, memberRequired, privateJson } from '@/lib/admin';
import { normalizeTourRegion } from '@/lib/tour-region.mjs';
import { pollAttraction, tourCatalog } from '@/lib/tour-catalog';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const me = identity(req);
  if (!me) return memberRequired();
  const catalog = await tourCatalog();
  if (identity(req) !== me) return memberRequired();
  return privateJson(catalog);
}

// Only names are stored in a travel poll. Never forward a free-text option to TourAPI.
export async function POST(req: NextRequest) {
  const me = identity(req);
  if (!me) return memberRequired();
  const body = await req.json().catch(() => null);
  if (typeof body?.place !== 'string' || !body.place.trim() || body.place.length > 250)
    return privateJson({ error: '여행지 이름을 확인해 주세요.' }, 400);

  const name = normalizeTourRegion(body.place.trim().replace(/\s+/g, ' '));
  const place = await pollAttraction(name);
  if (identity(req) !== me) return memberRequired();
  return privateJson({ place });
}

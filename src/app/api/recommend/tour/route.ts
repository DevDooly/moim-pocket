import type { NextRequest } from 'next/server';
import { identity, memberRequired, privateJson } from '@/lib/admin';
import { normalizeTourRegion } from '@/lib/tour-region.mjs';
import { tourCatalog } from '@/lib/tour-catalog';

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
  const { places } = await tourCatalog();
  if (identity(req) !== me) return memberRequired();
  const matches = places.filter(p => p.city + ' ' + p.spot === name);
  return privateJson({ place: matches.length === 1 ? matches[0] : null });
}

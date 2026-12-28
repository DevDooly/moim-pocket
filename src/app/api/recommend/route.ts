import type { NextRequest } from 'next/server';
import { identity, memberRequired, privateJson } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { region, regions, suggest, groupTour } from '@/lib/places';
import { tourCatalog } from '@/lib/tour-catalog';
import { activeParticipant } from '@/lib/roster';

export const dynamic = 'force-dynamic';

// Remember only public attraction IDs for this login, never member positions.
const lastGroupDraw = new WeakMap<object, string[]>();

export async function GET(req: NextRequest) {
  const me = identity(req);
  if (!me) return memberRequired();
  try {
    const [people, events] = await prisma.$transaction([
      prisma.member.findMany({
        where: activeParticipant,
        select: { id: true, contact: { select: { address: true, region: true } } },
      }),
      prisma.event.findMany({
        where: { startAt: { lt: new Date() }, OR: [{ location: { not: null } }, { address: { not: null } }] },
        orderBy: { startAt: 'desc' },
        select: { id: true, startAt: true, title: true, location: true, address: true },
      }),
    ]);
    if (identity(req) !== me || !people.some(p => p.id === me.id)) return memberRequired();

    // Fixed group, city-level ranking only. Never return other participants'
    // locations, per-person distances, private trip data, or a traceable score.
    const cities = people.map(({ id, contact }) => ({
      id, city: contact && regions.includes(contact.region) ? contact.region : region(contact?.address || ''),
    }));
    const origins = cities.map(p => p.city).filter(Boolean);
    const visited = events.flatMap(e => [e.location || '', e.address || '']);
    const tour = await tourCatalog();
    if (identity(req) !== me) return memberRequired();
    const choices = origins.length < 2 ? undefined : tour.places.length
      ? groupTour(tour.places, origins, visited, lastGroupDraw.get(me))
      : suggest(origins, visited);
    if (choices && tour.places.length) {
      lastGroupDraw.set(me, choices.flatMap(p => 'id' in p ? [p.id] : []));
    }
    const ranked = choices?.map(({ city, spot }) => ({ city, spot }));
    if (req.nextUrl.searchParams.get('shuffle') === '1') return privateJson({ ranked: ranked ?? [] });
    return privateJson({
      events, ranked, myRegion: cities.find(p => p.id === me.id)?.city || '',
      ...(req.nextUrl.searchParams.get('tour') === '1' && { tour }),
    });
  } catch {
    return privateJson({ error: '여행지 추천을 불러오지 못했어요.' }, 500);
  }
}

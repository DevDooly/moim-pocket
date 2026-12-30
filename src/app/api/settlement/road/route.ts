import { NextRequest, NextResponse } from 'next/server';
import { forbidden, isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { roadRequest, roadSchema } from '@/lib/trip';
import { RoadError } from '@/lib/road-provider';
import { getRoadDistance, roadsEnabled } from '@/lib/travel-services';
import { homeTag } from '@/lib/road-origin';
import { vehicleTollClass } from '@/lib/vehicles';

const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  const parsed = roadRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: '여행지와 경유지 주소를 확인하세요.' }, 400);
  if (!roadsEnabled()) return reply({ error: '서버에 카카오 REST API 키를 설정하세요.' }, 503);
  const { memberId, destination, waypoints, originTag, tollClass } = parsed.data;
  try {
    const contact = await prisma.memberContact.findUnique({
      where: { memberId },
      select: { memberId: true, address: true, vehicle: true },
    });
    if (!contact?.address) return reply({ error: '회원 정보에 운전자 집 주소를 등록하세요.' }, 422);
    if (homeTag(contact) !== originTag)
      return reply({ error: '집 주소가 변경되었습니다. 새로고침 후 다시 조회하세요.' }, 409);
    // An explicitly selected trip vehicle takes precedence over the profile.
    const category = tollClass ?? vehicleTollClass({ model: contact.vehicle ?? '', fuel: '보통휘발유' });
    const route = await getRoadDistance(contact.address, destination, waypoints, category);
    const road = roadSchema.parse({ ...route, originTag, calculatedAt: new Date().toISOString() });
    return reply({ road });
  } catch (e) {
    if (e instanceof RoadError) return reply({ error: e.message }, e.status);
    return reply({ error: '왕복 거리와 통행료를 조회하지 못했습니다. 다시 시도하세요.' }, 502);
  }
}

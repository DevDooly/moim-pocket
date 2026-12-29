import { NextRequest } from 'next/server';
import { allowAttempt, forbidden, identity, isAdmin, privateJson } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { originRequest } from '@/lib/recommendation-origin';
import { recommendationOrigins } from '@/lib/travel-services';

export async function POST(req: NextRequest) {
  if (!isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  if (req.nextUrl.search || !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || ''))
    return privateJson({ error: '올바른 출발지 요청이 아닙니다.' }, 400);
  const input = originRequest.safeParse(await req.json().catch(() => null));
  if (!input.success) return privateJson({ error: '회원 ID를 1~20개씩 선택해주세요.' }, 400);
  if (!allowAttempt('origins:' + identity(req)?.adminId, 15, 60_000))
    return privateJson({ error: '출발지 조회가 많습니다. 잠시 후 다시 시도해주세요.' }, 429);

  try {
    const members = await prisma.member.findMany({
      where: { id: { in: input.data.memberIds }, isActive: true, treasurerFor: null },
      select: { id: true, contact: { select: { address: true, region: true } } },
    });
    const origins = await recommendationOrigins(members, () =>
      !req.signal.aborted && isAdmin(req) && allowAttempt('origins:all', 120, 60_000));
    if (!isAdmin(req)) return forbidden();
    return privateJson({ origins });
  } catch {
    return privateJson({ error: '추천 출발지를 확인하지 못했습니다.' }, 500);
  }
}

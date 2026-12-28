import type { NextRequest } from 'next/server';
import { allowAttempt, forbidden, identity, isAdmin, privateJson } from '@/lib/admin';
import { activeTreasurer } from '@/lib/treasurer';
import { prisma } from '@/lib/prisma';
import { tourDirectory } from '@/lib/tour-catalog';
import { saveTourKey } from '@/lib/tour-key';
import { checkTourKey } from '@/lib/tour-provider';

export async function POST(req: NextRequest) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!me || !adminId || !isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  if (req.nextUrl.search || !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')
    || Number(req.headers.get('content-length')) > 2048)
    return privateJson({ error: '인증키 입력 방식을 확인해 주세요.' }, 400);
  const body = await req.json().catch(() => null);
  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  if (!/^(?:[\w+\/=-]|%[\da-fA-F]{2}){20,300}$/.test(key))
    return privateJson({ error: '공공데이터포털 일반 인증키를 입력해 주세요.' }, 400);
  if (process.env.TOUR_API_KEY?.trim())
    return privateJson({ error: '서버 환경 설정에서 인증키를 관리하고 있습니다.' }, 409);
  if (!allowAttempt('tour-key:' + adminId, 5, 300_000))
    return privateJson({ error: '인증 요청이 많아요. 5분 후 다시 시도해 주세요.' }, 429);
  try {
    const reason = await checkTourKey(key);
    if (reason) return privateJson({ error: reason === 'quota'
      ? '오늘의 요청 한도에 도달했어요. 내일 다시 시도해 주세요.'
      : reason === 'auth' ? '인증키와 국문 관광정보 서비스의 활용 승인 상태를 확인해 주세요.'
      : '관광공사에서 인증키를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 422);
    const admin = await prisma.member.findFirst({
      where: activeTreasurer(adminId, me.id), select: { id: true },
    });
    if (!admin || identity(req) !== me || !isAdmin(req)) return forbidden();
    await saveTourKey(tourDirectory(), key);
    return privateJson({ ok: true });
  } catch {
    return privateJson({ error: '인증키를 저장하지 못했어요. 서버 설정을 확인해 주세요.' }, 500);
  }
}

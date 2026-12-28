import { NextRequest } from 'next/server';
import {
  allowAttempt, checkAdminCode, clearAttempts, forbidden, groupRequired, identity,
  isAdmin, isGroupVerified, isLive, newSession, privateJson, tooMany, matchesCode,
} from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { activeTreasurer } from '@/lib/treasurer';

export async function POST(req: NextRequest) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  const { action, pin } = (await req.json().catch(() => null)) ?? {};
  if (action === 'logout_all') return newSession(req, null, false, true);
  if (action === 'verify_group') {
    const live = isLive(req);
    const scope = live ? 'live' : 'direct';
    if (!allowAttempt(scope, 15, 60_000)) return tooMany();
    if (!matchesCode(pin, live ? process.env.LIVE_GROUP_PIN : process.env.GROUP_PIN))
      return privateJson({ ok: false, message: '모임 입장 코드가 올바르지 않습니다.' }, 401);
    clearAttempts(scope);
    return newSession(req, null);
  }
  if (!isGroupVerified(req)) return groupRequired();
  const user = identity(req);
  if (action === 'logout_member') return newSession(req, null);
  if (action === 'logout') return newSession(req, user);
  if (action === 'verify_admin') {
    if (!user?.adminId) return forbidden();
    const denied = checkAdminCode(pin);
    if (denied) return denied;
    const admin = await prisma.member.findFirst({
      where: activeTreasurer(user.adminId, user.id), select: { id: true },
    });
    if (!admin || identity(req) !== user) return forbidden();
    return newSession(req, user, true);
  }
  return privateJson({ ok: false, message: '잘못된 요청입니다.' }, 400);
}

export function GET(req: NextRequest) {
  return privateJson({
    isAdmin: isAdmin(req), isGroupVerified: isGroupVerified(req), memberId: identity(req)?.id ?? null,
    canElevate: !!identity(req)?.adminId,
  });
}

import type { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  allowAttempt, clearAttempts, forbidden, identity, isAdmin, newSession, privateJson, revokeMember, tooMany,
} from './admin';
import { verifyPin } from './member-pin';
import { prisma } from './prisma';

const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('link_treasurer'), memberId: z.string().min(1).max(100), pin: z.string().regex(/^\d{6}$/) }).strict(),
  z.object({ action: z.literal('unlink_treasurer') }).strict(),
]);
const conflict = () => privateJson({ error: '연결 상태가 바뀌었어요. 새로고침 후 다시 시도하세요.' }, 409);

export async function changeTreasurer(req: NextRequest, input: unknown) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!adminId || !isAdmin(req)) return forbidden();
  const parsed = action.safeParse(input);
  if (!parsed.success) return privateJson({ error: '회원과 개인 PIN을 확인하세요.' }, 400);
  const cmd = parsed.data;
  const previous = me.id === adminId ? null : me.id;
  const memberId = cmd.action === 'link_treasurer' ? cmd.memberId : null;
  if (memberId === previous) return conflict();
  let verifiedHash: string | null = null;
  if (cmd.action === 'link_treasurer') {
    const bucket = 'member:' + cmd.memberId;
    if (!allowAttempt(bucket)) return tooMany();
    const account = await prisma.memberCredential.findFirst({
      where: {
        memberId: cmd.memberId, temporaryUntil: null,
        member: { role: 'MEMBER', isActive: true, treasurerOf: null },
      },
      select: { pinHash: true },
    });
    if (!account?.pinHash || !(await verifyPin(cmd.pin, account.pinHash)))
      return privateJson({ error: '본인의 활성 회원 계정과 개인 PIN을 확인하세요. 임시 PIN은 먼저 변경해야 합니다.' }, 401);
    verifiedHash = account.pinHash;
    clearAttempts(bucket);
  }

  try {
    const saved = await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({
        where: { id: adminId, role: 'ADMIN', isActive: true },
        select: { treasurerFor: { select: { memberId: true } } },
      });
      if (!admin || (admin.treasurerFor?.memberId ?? null) !== previous) return false;
      if (memberId) {
        const target = await tx.member.findFirst({
          where: {
            id: memberId, role: 'MEMBER', isActive: true, treasurerOf: null,
            credential: { pinHash: verifiedHash, temporaryUntil: null },
          }, select: { id: true },
        });
        if (!target) return false;
      }
      if (identity(req) !== me || !isAdmin(req)) return false;
      if (memberId) {
        await tx.treasurerLink.upsert({ where: { adminId }, update: { memberId }, create: { adminId, memberId } });
      } else {
        await tx.treasurerLink.delete({ where: { adminId } });
      }
      return true;
    });
    if (!saved) return conflict();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002','P2025','P2034'].includes(error.code)) return conflict();
    throw error;
  }

  // Other tabs and devices must not keep the previous role or a stale identity.
  for (const id of [adminId, previous, memberId]) if (id) revokeMember(id, req);
  if (!isAdmin(req)) return forbidden();
  return newSession(req, memberId ? { id: memberId, role: 'MEMBER', adminId } : { id: adminId, role: 'ADMIN' }, true);
}

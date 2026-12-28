import type { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { forbidden, identity, isAdmin, newSession, privateJson, revokeMember } from './admin';
import { prisma } from './prisma';

const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('link_treasurer'), memberId: z.string().trim().min(1).max(100) }).strict(),
  z.object({ action: z.literal('unlink_treasurer') }).strict(),
]);
const conflict = () => privateJson({ error: '연결 상태가 바뀌었어요. 새로고침 후 다시 시도하세요.' }, 409);

export function activeTreasurer(adminId: string, memberId: string): Prisma.MemberWhereInput {
  return {
    id: adminId, isActive: true, role: 'ADMIN',
    treasurerFor: memberId === adminId ? null : {
      memberId, member: { role: 'MEMBER', isActive: true },
    },
  };
}

export async function changeTreasurer(req: NextRequest, input: unknown) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!adminId || !isAdmin(req)) return forbidden();
  const parsed = action.safeParse(input);
  if (!parsed.success) return privateJson({ error: '연결할 회원을 확인하세요.' }, 400);
  const cmd = parsed.data;
  const previous = me.id === adminId ? null : me.id;
  const memberId = cmd.action === 'link_treasurer' ? cmd.memberId : null;
  if (memberId === previous) return conflict();

  try {
    const saved = await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({
        where: { id: adminId, role: 'ADMIN', isActive: true },
        select: { treasurerFor: { select: { memberId: true } } },
      });
      if (!admin || (admin.treasurerFor?.memberId ?? null) !== previous) return false;
      if (memberId) {
        const target = await tx.member.findFirst({
          where: { id: memberId, role: 'MEMBER', isActive: true, treasurerOf: null },
          select: { id: true },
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

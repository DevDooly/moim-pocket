import { Prisma } from '@prisma/client';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { forbidden, identity, isAdmin, privateJson, revokeMember } from './admin';
import { prisma } from './prisma';
import { activeTreasurer } from './treasurer';

const command = z.object({
  action: z.literal('delete_member'),
  id: z.string().min(1).max(100),
  expectedName: z.string().min(1).max(100),
}).strict();

const changed = () => privateJson({ error: '회원 상태가 바뀌었습니다. 목록을 다시 확인하세요.' }, 409);
const removedName = '삭제된 회원';

export async function deleteDormantMember(req: NextRequest, input: unknown) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!me || !adminId || !isAdmin(req)) return forbidden();
  const parsed = command.safeParse(input);
  if (!parsed.success) return privateJson({ error: '삭제할 회원을 확인하세요.' }, 400);
  const { id, expectedName } = parsed.data;
  if (id === me.id || id === adminId) return forbidden();
  try {
    const status = await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({ where: activeTreasurer(adminId, me.id), select: { id: true } });
      if (!admin || !isAdmin(req) || identity(req) !== me) return 'denied';
      const member = await tx.member.findUnique({
        where: { id }, select: {
          name: true, isActive: true, role: true, treasurerOf: true, treasurerFor: true,
          _count: { select: {
            transactions: true, duesRecords: true, rsvps: true, pollVotes: true,
            posts: true, comments: true, photos: true,
          } },
        },
      });
      if (!member || !['MEMBER', 'ADMIN'].includes(member.role) || member.name !== expectedName) return 'changed';
      if (member.treasurerOf || member.treasurerFor) return 'linked';
      if (member.isActive) return 'active';

      // Settlement participants are embedded in JSON and have no foreign key.
      // Keep an anonymous reference if removing the ID would orphan any history.
      const keepHistory = Object.values(member._count).some(count => count > 0) ||
        (await tx.tripSettlement.findMany({ select: { data: true } }))
          .some(({ data }) => JSON.stringify(data).includes(JSON.stringify(id)));
      if (!isAdmin(req) || identity(req) !== me) return 'denied';
      const where = { id, name: expectedName, isActive: false, role: member.role, treasurerFor: null, treasurerOf: null };
      if (!keepHistory) {
        await tx.member.delete({ where });
      } else {
        await tx.memberContact.deleteMany({ where: { memberId: id } });
        await tx.memberCredential.deleteMany({ where: { memberId: id } });
        await tx.member.update({ where, data: { role: 'DELETED', name: removedName } });
        // Only replace app-generated dues labels, preserving amounts and free-form ledger notes.
        const receipts = await tx.transaction.findMany({
          where: {
            memberId: id, sourceType: 'MANUAL', uniqueHash: { startsWith: 'BULK-DUES-' },
            description: { endsWith: '월 정기 회비 납부 (' + expectedName + ')' },
          },
          select: { id: true, description: true },
        });
        for (const receipt of receipts) {
          const month = receipt.description.match(/^([1-9]|1[0-2])월 정기 회비 납부 /)?.[1];
          if (month && receipt.description === month + '월 정기 회비 납부 (' + expectedName + ')') {
            await tx.transaction.update({ where: { id: receipt.id },
              data: { description: month + '월 정기 회비 납부 (' + removedName + ')' } });
          }
        }
      }
      return 'ok';
    });
    if (status === 'denied') return forbidden();
    if (status === 'linked') return privateJson({ error: '먼저 총무 회원 연결을 해제하세요.' }, 409);
    if (status === 'active') return privateJson({ error: '휴면 처리한 회원만 삭제할 수 있습니다.' }, 409);
    if (status !== 'ok') return changed();
    revokeMember(id);
    return privateJson({ ok: true });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && ['P2003', 'P2025', 'P2034'].includes(err.code))
      return changed();
    return privateJson({ error: '회원 삭제를 완료하지 못했습니다. 목록을 다시 확인하세요.' }, 500);
  }
}

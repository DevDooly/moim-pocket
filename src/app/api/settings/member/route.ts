import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { forbidden, identity, isAdmin, isLive, privateJson } from '@/lib/admin';
import { nickname, nicknameTaken } from '@/lib/nickname';
import { prisma } from '@/lib/prisma';
import { activeTreasurer } from '@/lib/treasurer';
import { profile } from '@/lib/trip';
import { profileHipassValue } from '@/lib/vehicles';

export const dynamic = 'force-dynamic';

const edit = profile.required().extend({
  nickname,
  expectedNickname: z.string().min(1).max(100),
  realName: profile.shape.realName.unwrap().min(1),
  hipassRegistered: profile.shape.hipassRegistered,
}).strict();

const select = {
  id: true, name: true, role: true, isActive: true,
  contact: { select: {
    realName: true, phone: true, address: true, region: true, bank: true,
    account: true, holder: true, vehicle: true, hipassRegistered: true, version: true,
  } },
} as const;
const empty = { realName: '', phone: '', address: '', region: '', bank: '', account: '', holder: '', vehicle: '', hipassRegistered: false, version: 0 };
const conflict = () => privateJson({ error: '회원 정보가 변경됐습니다. 다시 불러온 뒤 수정해 주세요.' }, 409);

async function memberProfile(req: NextRequest, id: string, changes?: z.infer<typeof edit>) {
  const me = identity(req);
  if (!me?.adminId || !isAdmin(req)) return forbidden();
  const adminId = me.adminId;
  const validSession = () => isAdmin(req) && identity(req) === me;
  try {
    const result = await prisma.$transaction(async tx => {
      // A linked treasurer has separate login and participant IDs.
      const admin = await tx.member.findFirst({
        where: activeTreasurer(adminId, me.id),
        select: { id: true },
      });
      if (!admin || !validSession()) return 'denied';
      const row = await tx.member.findFirst({
        where: { id, role: { in: ['MEMBER', 'ADMIN'] }, treasurerFor: null }, select,
      });
      if (!row || !changes) return row;
      const { memberId, version, expectedNickname, nickname: name, ...contact } = changes;
      if (row.name !== expectedNickname || (row.contact?.version ?? 0) !== version) return 'conflict';
      contact.hipassRegistered = profileHipassValue(contact, row.contact);
      if (await nicknameTaken(tx, name, memberId)) return 'duplicate';
      if (!validSession()) return 'denied';
      return tx.member.update({
        where: { id, name: expectedNickname, treasurerFor: null },
        data: {
          name,
          contact: row.contact
            ? { update: { where: { version }, data: { ...contact, version: { increment: 1 } } } }
            : { create: contact },
        },
        select,
      });
    });
    if (!validSession() || result === 'denied') return forbidden();
    if (!result) return privateJson({ error: '회원을 찾을 수 없습니다.' }, 404);
    if (result === 'conflict') return conflict();
    if (result === 'duplicate') return privateJson({ error: '이미 사용 중인 닉네임입니다.' }, 409);
    const { contact, ...member } = result;
    return privateJson({ member, contact: contact ?? empty });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code))
      return conflict();
    return privateJson({ error: '회원 정보를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}

export async function GET(req: NextRequest) {
  if (!isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  const ids = req.nextUrl.searchParams.getAll('id');
  const id = profile.shape.memberId.safeParse(ids[0]);
  if (!id.success || ids.length !== 1) return privateJson({ error: '회원 ID를 확인해 주세요.' }, 400);
  return memberProfile(req, id.data);
}

export async function POST(req: NextRequest) {
  if (!isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') ?? '')) return forbidden();
  const origin = req.headers.get('origin');
  const expected = isLive(req) ? process.env.MOIM_PUBLIC_ORIGIN
    : req.nextUrl.protocol + '//' + (req.headers.get('host') ?? req.nextUrl.host);
  if (origin && origin !== expected?.replace(/\/$/, '')) return forbidden();
  const parsed = edit.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: '닉네임과 이름, 연락처, 계좌 등 입력값을 확인해 주세요.' }, 400);
  return memberProfile(req, parsed.data.memberId, parsed.data);
}

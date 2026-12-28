import { forbidden, memberRequired, isAdmin, identity, revokeMember, privateJson } from '@/lib/admin';
import { nickname, nicknameTaken } from '@/lib/nickname';
import { NextRequest, NextResponse } from 'next/server';
import { prisma, ensureGroupSetting, publicSetting } from '@/lib/prisma';
import { changeTreasurer } from '@/lib/treasurer';
import { deleteDormantMember } from '@/lib/delete-member';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!identity(req)) return memberRequired();
  try {
    const setting = await ensureGroupSetting();
    const members = await prisma.member.findMany({
      where: { treasurerFor: null, role: { not: 'DELETED' } },
      orderBy: [{ isActive: 'desc' }, { joinedAt: 'asc' }],
    });

    const user = identity(req);
    if (!user) return memberRequired();
    return privateJson({
      setting: publicSetting(setting), members,
      ...(isAdmin(req) ? { treasurerMemberId: user.adminId === user.id ? null : user.id } : {}),
    });
  } catch (error) {
    console.error('Settings GET error:', error);
    return NextResponse.json({ error: '설정 정보를 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site' ||
      !req.headers.get('content-type')?.startsWith('application/json')) return forbidden();
  try {
    const body = await req.json();
    const { action } = body;
    if (action === 'delete_member') return await deleteDormantMember(req, body);
    if (action === 'link_treasurer' || action === 'unlink_treasurer') return await changeTreasurer(req, body);

    if (action === 'update_setting') {
      const { groupName, bankAccount, monthlyFee, rulesMarkdown } = body;
      await ensureGroupSetting();

      const updated = await prisma.groupSetting.update({
        where: { id: 'default' },
        data: {
          groupName: groupName !== undefined ? String(groupName).trim() : undefined,
          bankAccount: bankAccount !== undefined ? String(bankAccount).trim() : undefined,
          monthlyFee: monthlyFee !== undefined ? Number(monthlyFee) : undefined,
          rulesMarkdown: rulesMarkdown !== undefined ? String(rulesMarkdown) : undefined,
        },
      });

      return NextResponse.json({ ok: true, setting: publicSetting(updated) });
    }

    if (action === 'add_member' || action === 'update_member') {
      const { id, name, role, isActive } = body;
      const add = action === 'add_member';
      const parsed = nickname.safeParse(name);
      if ((add || name !== undefined) && !parsed.success) return privateJson({ error: '닉네임은 글자, 숫자, 공백, 점, 하이픈, 밑줄로 20자까지 입력해주세요.' }, 400);
      if (!add && typeof id !== 'string') return privateJson({ error: '회원 ID를 확인해주세요.' }, 400);
      if ((role !== undefined && !['MEMBER', 'ADMIN'].includes(role)) || (isActive !== undefined && typeof isActive !== 'boolean'))
        return privateJson({ error: '회원 상태를 확인해주세요.' }, 400);
      if (!add && (id === identity(req)?.id || id === identity(req)?.adminId) && (role !== undefined || isActive === false)) {
        return privateJson({ error: '현재 로그인한 총무의 권한은 해제할 수 없습니다.' }, 400);
      }
      const member = await prisma.$transaction(async tx => {
        if (parsed.data && await nicknameTaken(tx, parsed.data, add ? undefined : id)) return null;
        if (add) return tx.member.create({
          data: { name: parsed.data!, role: role ?? 'MEMBER', credential: { create: {} } },
        });
        const current = await tx.member.findUnique({
          where: { id }, select: { role: true, treasurerOf: true, treasurerFor: true },
        });
        if (!current || current.role === 'DELETED') return 'gone';
        if ((current.treasurerOf || current.treasurerFor) && (role !== undefined || isActive === false)) return 'linked';
        if ((role && role !== current.role) || isActive === false) {
          await tx.memberCredential.updateMany({
            where: { memberId: id }, data: { pinHash: null, temporaryUntil: null },
          });
        }
        return tx.member.update({ where: { id }, data: { name: parsed.data, role, isActive } });
      });
      if (member === 'gone') return privateJson({ error: '이미 삭제된 회원입니다.' }, 404);
      if (member === 'linked') return privateJson({ error: '총무 회원 연결을 먼저 해제하세요.' }, 409);
      if (!member) return privateJson({ error: '이미 사용 중인 닉네임입니다.' }, 409);
      if (!add && (isActive === false || role !== undefined)) revokeMember(id);
      return privateJson({ ok: true, member });
    }

    return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  } catch (error) {
    console.error('Settings POST error:', error);
    return NextResponse.json({ error: '설정 저장 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

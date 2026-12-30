import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  allowAttempt, checkAdminCode, clearAttempts, forbidden, groupRequired,
  identity, isAdmin, isGroupVerified, memberRequired, newSession,
  privateJson, revokeMember, tooMany,
} from '@/lib/admin';
import { hashPin, verifyPin } from '@/lib/member-pin';
import { nickname, nicknameTaken } from '@/lib/nickname';
import { prisma } from '@/lib/prisma';
import { profile } from '@/lib/trip';
import { profileHipassValue } from '@/lib/vehicles';

export const dynamic = 'force-dynamic';

const memberId = z.string().min(1).max(100);
const pin = z.string().regex(/^\d{6}$/);
const fields = profile.omit({ memberId: true, version: true }).extend({
  nickname, realName: z.string().trim().min(1).max(40),
});
const command = z.discriminatedUnion('action', [
  fields.extend({ action: z.literal('register'), pin }).strict(),
  fields.extend({ action: z.literal('register_treasurer'), pin }).strict(),
  fields.extend({
    action: z.literal('update'), expectedMemberId: memberId, version: z.number().int().nonnegative(),
  }).strict(),
  z.object({ action: z.literal('login'), memberId, pin: z.string().regex(/^\d{6,12}$/), newPin: pin.optional() }).strict(),
  z.object({ action: z.literal('change_pin'), expectedMemberId: memberId, oldPin: pin, pin }).strict(),
  z.object({ action: z.literal('reset_pin'), memberId }).strict(),
]);

const fail = (error: string, status = 400) => privateJson({ error }, status);
const retry = () => fail('정보가 변경되었습니다. 다시 불러온 뒤 수정해주세요.', 409);
const duplicate = () => fail('이미 사용 중인 닉네임입니다.', 409);
const wrongPin = () => fail('로그인 정보를 확인하거나 총무에게 임시 PIN을 요청해주세요.', 401);
const empty = { realName: '', phone: '', address: '', region: '', vehicle: '', hipassRegistered: false, bank: '', account: '', holder: '', version: 0 };

export async function GET(req: NextRequest) {
  const me = identity(req);
  if (!me) return memberRequired();
  if (req.nextUrl.search) return fail('본인 정보만 조회할 수 있습니다.', 403);
  const row = await prisma.member.findFirst({
    where: { id: me.id, isActive: true, role: me.role },
    select: { id: true, role: true, name: true, contact: true },
  });
  if (!row) return memberRequired();
  const { contact, ...member } = row;
  return privateJson({ member, contact: contact ?? empty, temporary: false });
}

async function login(req: NextRequest, id: string, submitted: string, newPin?: string) {
  const member = await prisma.member.findFirst({
    where: { id, isActive: true },
    select: {
      id: true, role: true, credential: true,
      treasurerFor: { select: { member: { select: { id: true, role: true, isActive: true } } } },
    },
  });
  if (!member) return wrongPin();
  if (member.role === 'ADMIN') {
    const denied = checkAdminCode(submitted);
    if (denied) return denied;
    const target = member.treasurerFor?.member;
    if (target && (!target.isActive || target.role !== 'MEMBER')) return wrongPin();
    return newSession(req, target ? { ...target, adminId: id } : member, true);
  }

  const key = 'member:' + id;
  if (!allowAttempt(key)) return tooMany();
  const credential = member.credential;
  if (!credential?.pinHash || !(await verifyPin(submitted, credential.pinHash))) return wrongPin();
  if (credential.temporaryUntil) {
    if (credential.temporaryUntil.getTime() <= Date.now()) return wrongPin();
    if (!newPin) return privateJson({ requiresChange: true, error: '새 개인 PIN을 설정해주세요.' }, 428);
    if (newPin === submitted) return fail('임시 PIN과 다른 번호를 입력해주세요.');
    const replacement = await hashPin(newPin);
    const changed = await prisma.memberCredential.updateMany({
      where: { memberId: id, pinHash: credential.pinHash, temporaryUntil: { gt: new Date() }, member: { isActive: true, role: 'MEMBER' } },
      data: { pinHash: replacement, temporaryUntil: null },
    });
    if (!changed.count) return wrongPin();
    revokeMember(id);
    credential.pinHash = replacement;
  }
  // Re-read the link after verifying the PIN. A personal login starts in member mode.
  const current = await prisma.member.findFirst({
    where: { id, isActive: true, role: 'MEMBER', credential: { pinHash: credential.pinHash, temporaryUntil: null } },
    select: { treasurerOf: { select: { adminId: true } } },
  });
  if (!current) return wrongPin();
  clearAttempts(key);
  return newSession(req, { id, role: 'MEMBER', adminId: current.treasurerOf?.adminId });
}

export async function POST(req: NextRequest) {
  if (!isGroupVerified(req)) return groupRequired();
  if (req.headers.get('sec-fetch-site') === 'cross-site' || !req.headers.get('content-type')?.startsWith('application/json'))
    return fail('요청 형식을 확인해주세요.', 403);
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail('입력값을 확인해주세요. 닉네임은 글자와 숫자, 공백, 점, 하이픈, 밑줄만 사용할 수 있습니다.');
  const cmd = parsed.data;
  const me = identity(req);
  try {
    if (cmd.action === 'login' || cmd.action === 'register' || cmd.action === 'register_treasurer') {
      const adminId = cmd.action === 'register_treasurer' ? me?.adminId : undefined;
      if (cmd.action === 'register_treasurer' && (!adminId || me?.id !== adminId || !isAdmin(req))) return forbidden();
      if (me && !adminId) return fail('먼저 현재 프로필에서 로그아웃해주세요.', 409);
      if (cmd.action === 'login') return await login(req, cmd.memberId, cmd.pin, cmd.newPin);
      if (!allowAttempt('registration', 30, 60_000)) return tooMany();
      const { action, pin, nickname: name, ...contact } = cmd;
      contact.hipassRegistered = profileHipassValue(contact);
      const pinHash = await hashPin(pin);
      const member = await prisma.$transaction(async tx => {
        if (await nicknameTaken(tx, name)) return null;
        if (adminId && (!isAdmin(req) || identity(req) !== me)) return 'conflict';
        const created = await tx.member.create({
          data: { name, role: 'MEMBER', contact: { create: contact }, credential: { create: { pinHash } } },
          select: { id: true, role: true },
        });
        if (adminId) await tx.treasurerLink.create({ data: { adminId, memberId: created.id } });
        return created;
      });
      if (member === 'conflict') return retry();
      if (!member) return duplicate();
      if (adminId) {
        revokeMember(adminId, req);
        if (!isAdmin(req)) return forbidden();
      }
      return newSession(req, { ...member, adminId }, !!adminId);
    }

    if (!me) return memberRequired();
    if (cmd.action === 'reset_pin') {
      if (!isAdmin(req)) return forbidden();
      const temporaryPin = randomInt(100000, 1000000).toString();
      const pinHash = await hashPin(temporaryPin);
      const changed = await prisma.memberCredential.updateMany({
        where: { memberId: cmd.memberId, member: { role: 'MEMBER', isActive: true } },
        data: { pinHash, temporaryUntil: new Date(Date.now() + 86400000) },
      });
      if (!changed.count) return fail('활성 일반 회원만 임시 PIN을 받을 수 있습니다.');
      revokeMember(cmd.memberId);
      clearAttempts('member:' + cmd.memberId);
      return privateJson({ ok: true, temporaryPin });
    }

    // The guard catches stale tabs. The session alone selects the database record.
    if (cmd.expectedMemberId !== me.id) return memberRequired();
    if (cmd.action === 'change_pin') {
      if (me.role !== 'MEMBER') return forbidden();
      if (cmd.pin === cmd.oldPin) return fail('기존과 다른 PIN을 입력해주세요.');
      const key = 'member:' + me.id;
      if (!allowAttempt(key)) return tooMany();
      const old = await prisma.memberCredential.findUnique({ where: { memberId: me.id } });
      if (!old?.pinHash || old.temporaryUntil || !(await verifyPin(cmd.oldPin, old.pinHash))) return wrongPin();
      const pinHash = await hashPin(cmd.pin);
      const changed = await prisma.memberCredential.updateMany({
        where: { memberId: me.id, pinHash: old.pinHash, member: { isActive: true, role: 'MEMBER' } },
        data: { pinHash },
      });
      if (!changed.count) return retry();
      clearAttempts(key);
      revokeMember(me.id);
      return newSession(req, me);
    }

    const { action, nickname: name, version, expectedMemberId, ...contact } = cmd;
    const result = await prisma.$transaction(async tx => {
      const row = await tx.member.findFirst({
        where: { id: me.id, isActive: true, role: me.role },
        select: { id: true, contact: { select: { version: true, vehicle: true, hipassRegistered: true } } },
      });
      if (!row || (row.contact?.version ?? 0) !== version || identity(req)?.id !== me.id) return 'conflict';
      contact.hipassRegistered = profileHipassValue(contact, row.contact);
      if (await nicknameTaken(tx, name, me.id)) return 'duplicate';
      await tx.member.update({
        where: { id: me.id },
        data: { name, contact: { upsert: { create: contact, update: { ...contact, version: { increment: 1 } } } } },
      });
      return 'ok';
    });
    if (result === 'duplicate') return duplicate();
    return result === 'ok' ? privateJson({ ok: true }) : retry();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code)) return retry();
    return fail('프로필을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.', 500);
  }
}

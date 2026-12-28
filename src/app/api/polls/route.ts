import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { memberRequired, identity, forbidden, isAdmin, privateJson } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { activeParticipant, linkedLogins } from '@/lib/roster';
import { pollResult } from '@/lib/poll-result';
import { activeTreasurer } from '@/lib/treasurer';

export const dynamic = 'force-dynamic';

const id = z.string().trim().min(1).max(100);
const text = z.string().trim().min(1);
const command = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_poll'),
    isTravel: z.boolean().optional(),
    title: text, options: z.array(text).min(2),
    allowMultiple: z.boolean().default(false),
    allowAddOption: z.boolean().default(true),
    closesAt: z.string().nullish(),
  }),
  z.object({ action: z.literal('vote'), pollId: id, memberId: id, optionIds: z.array(id) }),
  z.object({ action: z.literal('add_option'), pollId: id, text }),
  z.object({ action: z.literal('close_poll'), pollId: id }),
]);
const missing = () => privateJson({ error: '이미 삭제됐거나 찾을 수 없는 투표입니다.' }, 404);
const duplicate = () => privateJson({ error: '같은 선택지가 이미 있습니다.' }, 400);
function failed(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2003', 'P2025', 'P2034'].includes(error.code)) {
    return privateJson({ error: '투표가 변경됐습니다. 목록을 다시 확인해 주세요.' }, 409);
  }
  return privateJson({ error: '투표를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500);
}

export async function GET(req: NextRequest) {
  if (!identity(req)) return memberRequired();
  try {
    const member = { id: true, name: true };
    const [polls, activeMembers, links] = await Promise.all([
      prisma.poll.findMany({
        include: {
          schedule: { select: { isTravel: true, eventId: true } },
          options: { include: { votes: { include: { member: { select: member } } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.member.findMany({ where: activeParticipant, select: member, orderBy: { joinedAt: 'asc' } }),
      linkedLogins(),
    ]);
    if (!identity(req)) return memberRequired();
    const now = new Date();
    return privateJson({
      activeMembers,
      polls: polls.map((poll) => {
        const { archived, ...result } = pollResult(poll, links, now);
        const { schedule: _, ...details } = poll;
        return {
          ...details, ...result,
          options: poll.options.map((option) => ({
            ...option,
            votes: option.votes.filter((v) => !archived.has(v.memberId)),
            previousVotes: option.votes.filter((v) => archived.has(v.memberId)),
          })),
        };
      }),
    });
  } catch {
    return privateJson({ error: '투표 목록을 불러오지 못했습니다.' }, 500);
  }
}

async function manage(req: NextRequest, pollId: string, action: 'close' | 'delete') {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!me || !adminId || !isAdmin(req)) return forbidden();
  try {
    return await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({
        where: activeTreasurer(adminId, me.id), select: { id: true },
      });
      if (!admin || !isAdmin(req) || identity(req) !== me) return forbidden();

      // PollOption and PollVote both cascade on deletion, including votes in closed polls.
      const where = { id: pollId };
      const result = action === 'delete'
        ? await tx.poll.deleteMany({ where })
        : await tx.poll.updateMany({ where, data: { isClosed: true } });
      return result.count ? privateJson({ ok: true }) : missing();
    });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(req: NextRequest) {
  const me = identity(req);
  if (!me) return memberRequired();
  if (req.headers.get('sec-fetch-site') === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) return forbidden();
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return privateJson({ error: '투표 요청을 확인해 주세요. 새 투표에는 제목과 선택지 2개 이상이 필요합니다.' }, 400);
  const cmd = parsed.data;
  if (cmd.action === 'close_poll') return manage(req, cmd.pollId, 'close');
  try {
    if (cmd.action === 'create_poll') {
      if (new Set(cmd.options).size !== cmd.options.length) return duplicate();
      const closesAt = cmd.closesAt ? new Date(cmd.closesAt) : null;
      if (closesAt && !(closesAt > new Date()))
        return privateJson({ error: '마감 일시는 현재보다 늦은 시간으로 정해 주세요.' }, 400);
      if (identity(req) !== me) return memberRequired();
      const poll = await prisma.poll.create({
        data: {
          title: cmd.title, allowMultiple: cmd.allowMultiple, allowAddOption: cmd.allowAddOption, closesAt,
          schedule: cmd.isTravel === undefined ? undefined : { create: { isTravel: cmd.isTravel } },
          options: { create: cmd.options.map(text => ({ text })) },
        },
      });
      return privateJson({ ok: true, poll });
    }

    if (cmd.action === 'vote' && cmd.memberId !== me.id) return forbidden();
    // Serialize voting and option changes with closure/deletion. Stale choices must
    // not clear the member's previous vote or get written into another poll.
    return await prisma.$transaction(async tx => {
      const poll = await tx.poll.findUnique({ where: { id: cmd.pollId }, include: { options: true } });
      if (!poll) return missing();
      const participant = await tx.member.findFirst({
        where: { id: me.id, ...activeParticipant }, select: { id: true },
      });
      if (!participant || identity(req) !== me) return memberRequired();
      if (poll.isClosed || (poll.closesAt && poll.closesAt <= new Date()))
        return privateJson({ error: '이미 마감된 투표입니다.' }, 400);
      if (cmd.action === 'add_option') {
        if (!poll.allowAddOption) return privateJson({ error: '선택지를 추가할 수 없는 투표입니다.' }, 400);
        if (poll.options.some(o => o.text.trim() === cmd.text)) return duplicate();
        const option = await tx.pollOption.create({ data: { pollId: poll.id, text: cmd.text } });
        return privateJson({ ok: true, option });
      }

      const options = poll.options.map(o => o.id);
      if ((!poll.allowMultiple && cmd.optionIds.length > 1) ||
          new Set(cmd.optionIds).size !== cmd.optionIds.length ||
          cmd.optionIds.some(optionId => !options.includes(optionId))) {
        return privateJson({ error: '투표 선택지를 다시 확인해 주세요.' }, 400);
      }
      await tx.pollVote.deleteMany({ where: { memberId: me.id, optionId: { in: options } } });
      if (cmd.optionIds.length) await tx.pollVote.createMany({
        data: cmd.optionIds.map(optionId => ({ optionId, memberId: me.id })),
      });
      return privateJson({ ok: true });
    });
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  const ids = req.nextUrl.searchParams.getAll('id');
  const pollId = id.safeParse(ids[0]);
  if (!pollId.success || ids.length !== 1) return privateJson({ error: '삭제할 투표를 확인해 주세요.' }, 400);
  return manage(req, pollId.data, 'delete');
}

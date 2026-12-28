import { forbidden, memberRequired, isAdmin, identity, privateJson } from '@/lib/admin';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { activeParticipant, canParticipate, linkedLogins, previousResponders } from '@/lib/roster';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { Prisma, type Event } from '@prisma/client';
import { eventDestination, moveTrip, tripSchema } from '@/lib/trip';
import { activeTreasurer } from '@/lib/treasurer';
import { pollResult } from '@/lib/poll-result';

export const dynamic = 'force-dynamic';

const dateTime = z.string().refine(value => Number.isFinite(Date.parse(value)));
const eventFields = z.object({
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  location: z.string().trim().nullish(),
  // Map links belong in location. Only the public destination address is used for routing.
  address: z.string().max(250).trim().refine(value => !value || (
    /[\p{L}\p{N}]/u.test(value) && !/[\p{Cc}\p{Cs}]|:\/\/|^(?:[a-z][\w+.-]*:|\/\/)/iu.test(value)
  )).nullish(),
  startAt: dateTime,
  endAt: dateTime.or(z.literal('')).nullish(),
});

const settlementFields = { select: { version: true, data: true } };
type ScheduleRow = Event & { settlement: { version: number; data: Prisma.JsonValue } | null };

// Detect changes in both the event and its dependent settlement between
// displaying a confirmation and committing a destructive change.
function revision(e: ScheduleRow) {
  return createHash('sha256').update(JSON.stringify([
    e.id, e.title, e.description, e.location, e.address, e.startAt, e.endAt, e.settlement?.version,
  ])).digest('hex');
}

function management(row: ScheduleRow) {
  const trip = row.settlement && tripSchema.safeParse(row.settlement.data);
  return {
    revision: revision(row), isSettled: !!row.settlement,
    settlementLocked: !!(trip?.success && trip.data.locked),
    hasPayments: !!(trip?.success && trip.data.paid.length),
  };
}

const conflict = () => privateJson({ error: '일정 또는 정산이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.' }, 409);

async function manage(req: NextRequest, id: unknown, expected: unknown, data?: z.infer<typeof eventFields>) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!me || !adminId || !isAdmin(req) || req.headers.get('sec-fetch-site') === 'cross-site') return forbidden();
  if (typeof id !== 'string' || !id || typeof expected !== 'string' || !expected) return conflict();
  try {
    return await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({ where: activeTreasurer(adminId, me.id), select: { id: true } });
      const current = await tx.event.findUnique({ where: { id }, include: { settlement: settlementFields } });
      if (!admin || !isAdmin(req) || identity(req) !== me) return forbidden();
      if (!current || revision(current) !== expected) return conflict();
      if (!data) {
        // Remove only the schedule-owned records. Preserve bank history and photo albums.
        await tx.transaction.updateMany({ where: { eventId: id }, data: { eventId: null } });
        await tx.album.updateMany({ where: { eventId: id }, data: { eventId: null } });
        await tx.tripSettlement.deleteMany({ where: { eventId: id } });
        await tx.event.delete({ where: { id } });
        return privateJson({ ok: true });
      }
      const destination = eventDestination(data);
      if (current.settlement && destination !== eventDestination(current)) {
        const parsed = tripSchema.safeParse(current.settlement.data);
        if (!parsed.success) return privateJson({ error: '기존 정산 내역을 확인한 뒤 수정해 주세요.' }, 409);
        if (parsed.data.destination !== destination) {
          const next = moveTrip(parsed.data, destination);
          await tx.tripSettlement.update({
            where: { eventId: id, version: current.settlement.version },
            data: { data: next, version: { increment: 1 } },
          });
        }
      }
      const event = await tx.event.update({ where: { id }, data: eventData(data) });
      return privateJson({ ok: true, event });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2025', 'P2034'].includes(error.code))
      return conflict();
    return privateJson({ error: '일정을 변경하지 못했습니다. 다시 시도해 주세요.' }, 500);
  }
}

function eventData({ title, description, location, address, startAt, endAt }: z.infer<typeof eventFields>) {
  return {
    title, description: description || null, location: location || null, address: address || null,
    startAt: new Date(startAt), endAt: endAt ? new Date(endAt) : null,
  };
}

const fromPoll = eventFields.extend({
  pollId: z.string().min(1).max(100),
  optionId: z.string().min(1).max(100),
});
const pollConflict = () => privateJson({ error: '투표 결과나 등록된 일정이 변경됐습니다. 투표를 다시 확인해 주세요.' }, 409);

async function createFromPoll(req: NextRequest, input: unknown) {
  const me = identity(req);
  const adminId = me?.adminId;
  if (!me || !adminId || !isAdmin(req)) return forbidden();
  const parsed = fromPoll.safeParse(input);
  if (!parsed.success) return privateJson({ error: '투표와 여행지 정보를 확인해 주세요.' }, 400);
  const { pollId, optionId, ...fields } = parsed.data;
  try {
    return await prisma.$transaction(async tx => {
      const admin = await tx.member.findFirst({ where: activeTreasurer(adminId, me.id), select: { id: true } });
      if (!admin || !isAdmin(req) || identity(req) !== me) return forbidden();
      const poll = await tx.poll.findUnique({
        where: { id: pollId },
        select: {
          isClosed: true, closesAt: true,
          schedule: { select: { isTravel: true, eventId: true } },
          options: { select: { id: true, text: true, votes: { select: { memberId: true } } } },
        },
      });
      if (!poll || poll.schedule?.eventId) return pollConflict();
      const result = pollResult(poll, await linkedLogins(tx));
      const winner = poll.options.find(o => o.id === optionId);
      if (!winner || !result.winnerOptionIds.includes(optionId) || winner.text.trim() !== fields.location)
        return pollConflict();
      if (!isAdmin(req) || identity(req) !== me) return forbidden();
      const event = await tx.event.create({ data: eventData({ ...fields, location: winner.text.trim() }) });
      // A duplicate attempt must roll back the event too, including concurrent
      // submissions for different winners of a tied poll.
      if (poll.schedule) {
        await tx.pollSchedule.update({ where: { pollId, AND: { eventId: null } }, data: { eventId: event.id } });
      } else {
        await tx.pollSchedule.create({ data: { pollId, isTravel: true, eventId: event.id } });
      }
      return privateJson({ ok: true, event });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2025', 'P2034'].includes(error.code))
      return pollConflict();
    return privateJson({ error: '여행 일정을 등록하지 못했습니다. 다시 시도해 주세요.' }, 500);
  }
}

export async function GET(req: NextRequest) {
  if (!identity(req)) return memberRequired();
  try {
    const admin = isAdmin(req);
    const events = await prisma.event.findMany({
      include: {
        settlement: admin && settlementFields,
        rsvps: {
          include: { member: true },
        },
        transactions: admin && {
          include: { member: true },
          orderBy: { date: 'desc' },
        },
        albums: true,
      },
      orderBy: { startAt: 'asc' },
    });

    const members = await prisma.member.findMany({
      where: activeParticipant,
      orderBy: { joinedAt: 'asc' },
    });

    const links = await linkedLogins();
    if (!identity(req) || (admin && !isAdmin(req))) return forbidden();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return privateJson({
      events: events.map(row => {
        const { settlement: _, transactions, ...event } = row;
        const archived = previousResponders(links, event.rsvps, (event.endAt ?? event.startAt) < today);
        return {
          ...event,
          rsvps: event.rsvps.filter((r) => !archived.has(r.memberId)),
          previousRsvps: event.rsvps.filter((r) => archived.has(r.memberId)),
          ...(admin && management(row)),
          transactions: admin ? transactions : [],
        };
      }),
      members,
    });
  } catch (error) {
    console.error('Schedule GET error:', error);
    return privateJson({ error: '일정을 불러오지 못했습니다.' }, 500);
  }
}

export async function POST(req: NextRequest) {
  if (!identity(req)) return memberRequired();
  if (req.headers.get('sec-fetch-site') === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) return forbidden();
  try {
    const body = await req.json().catch(() => null);
    if (!body) return privateJson({ error: '일정 요청을 확인해 주세요.' }, 400);
    const { action } = body;

    if (action === 'create_event' || action === 'update_event' || action === 'create_from_poll') {
      if (action !== 'create_event' && !isAdmin(req)) return forbidden();
      const parsed = eventFields.safeParse(body);
      if (!parsed.success) {
        const addressError = parsed.error.issues.some(issue => issue.path[0] === 'address');
        return privateJson({ error: addressError
          ? '여행지 주소는 250자 이내로 입력해 주세요. 지도 링크는 여행지 칸에 넣어 주세요.'
          : '일정 제목과 날짜, 장소를 확인해 주세요.' }, 400);
      }
      const { startAt, endAt } = parsed.data;
      if (endAt && Date.parse(endAt) < Date.parse(startAt))
        return privateJson({ error: '종료 일시가 시작 일시보다 빠릅니다.' }, 400);

      if (action === 'update_event') return await manage(req, body.id, body.revision, parsed.data);
      if (action === 'create_from_poll') return await createFromPoll(req, body);
      const event = await prisma.event.create({ data: eventData(parsed.data) });

      return privateJson({ ok: true, event });
    }

    if (action === 'rsvp') {
      const { eventId, memberId, status } = body;
      if (memberId !== identity(req)?.id && !isAdmin(req)) return forbidden();
      if (typeof eventId !== 'string' || !eventId || typeof memberId !== 'string' || !['ATTEND', 'ABSENT', 'MAYBE'].includes(status)) {
        return privateJson({ error: '필수 파라미터가 누락되었습니다.' }, 400);
      }
      if (!(await canParticipate(memberId))) return forbidden();

      const rsvp = await prisma.eventRsvp.upsert({
        where: {
          eventId_memberId: { eventId, memberId },
        },
        update: { status },
        create: { eventId, memberId, status },
      });

      return privateJson({ ok: true, rsvp });
    }

    return privateJson({ error: '잘못된 요청입니다.' }, 400);
  } catch {
    return privateJson({ error: '일정 처리 중 오류가 발생했습니다.' }, 500);
  }
}

export async function DELETE(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  return manage(req, params.get('id'), params.get('revision'));
}

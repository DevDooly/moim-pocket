import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { isAdmin, forbidden } from '@/lib/admin';
import { prisma } from '@/lib/prisma';
import { eventDestination, moveTrip, profile, tripSchema, problem, tollPlan } from '@/lib/trip';
import { driverHipass, profileHipassValue, vehicleTollClass } from '@/lib/vehicles';
import { homeTag } from '@/lib/road-origin';
import { roadsEnabled } from '@/lib/travel-services';

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const conflict = () => response({ error: '다른 화면에서 변경되었습니다. 새로고침 후 확인하세요.' }, 409);

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  if (req.nextUrl.searchParams.get('view') === 'schedule') {
    const events = await prisma.event.findMany({
      orderBy: { startAt: 'desc' },
      select: {
        id: true, title: true, startAt: true, endAt: true, location: true, address: true,
        settlement: { select: { version: true } },
      },
    });
    const versions = await prisma.memberContact.findMany({ select: { memberId: true, version: true } });
    const contactVersions = Object.fromEntries(versions.map(v => [v.memberId, v.version]));
    return isAdmin(req) ? response({ events, contactVersions }) : forbidden();
  }
  const [people, events] = await prisma.$transaction([
    prisma.member.findMany({
      select: {
        id: true, name: true, role: true, isActive: true, contact: true,
        treasurerFor: { select: { memberId: true } },
      },
      orderBy: { joinedAt: 'asc' },
    }),
    prisma.event.findMany({
      orderBy: { startAt: 'desc' },
      select: {
        id: true,
        title: true,
        startAt: true,
        endAt: true,
        location: true,
        address: true,
        rsvps: {
          where: { status: 'ATTEND', member: { treasurerFor: null, role: { not: 'DELETED' } } },
          select: { memberId: true },
        },
        transactions: { where: { type: 'EXPENSE' }, select: { amount: true, description: true } },
        settlement: { select: { data: true, version: true } },
      },
    }),
  ]);
  // Preserve labels, route origins and transfer details for saved trips only.
  const priorRiders = new Set<string>();
  if (people.some((p) => p.treasurerFor || p.role === 'DELETED')) {
    for (const event of events) {
      if (!event.settlement) continue;
      const trip = tripSchema.safeParse(event.settlement.data);
      if (trip.success) for (const rider of trip.data.riders) priorRiders.add(rider.memberId);
    }
  }
  if (!isAdmin(req)) return forbidden();
  return response({
    people: people
      .filter((p) => (!p.treasurerFor && p.role !== 'DELETED') || priorRiders.has(p.id))
      .map(({ treasurerFor, role, ...p }) => {
        if (role === 'DELETED')
          return { id: p.id, name: '삭제된 회원', isActive: false, contact: null, deleted: true };
        return {
          ...p,
          ...(treasurerFor && { isActive: false, replacedBy: treasurerFor.memberId }),
          originTag: homeTag(p.contact),
        };
      }),
    events,
    roadsEnabled: roadsEnabled(),
  });
}

const revision = { eventId: z.string().min(1), version: z.number().int().nonnegative() };
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('contact'), contact: profile }),
  z.object({ action: z.literal('save'), ...revision, trip: tripSchema, expectedDestination: z.string().max(250).optional() }),
  z.object({ action: z.literal('payment'), ...revision, key: z.string(), paid: z.boolean() }),
  z.object({ action: z.literal('reopen'), ...revision }),
]);

export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return response(
      { error: '입력 값을 확인하세요. 전화번호와 계좌번호는 숫자, 공백, 하이픈을 사용하세요.' },
      400,
    );
  try {
    // Keep participant checks and writes atomic with deletion and anonymization.
    return await prisma.$transaction(tx => save(req, tx, parsed.data));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2025', 'P2034'].includes(error.code))
      return conflict();
    return response({ error: '저장하지 못했습니다. 입력 내용을 다시 확인하세요.' }, 500);
  }
}

async function save(req: NextRequest, tx: Prisma.TransactionClient, cmd: z.infer<typeof command>) {
  if (!isAdmin(req)) return forbidden();
  if (cmd.action === 'contact') {
    const { memberId, version, ...fields } = cmd.contact;
    const prior = version && (fields.vehicle === undefined || fields.hipassRegistered === undefined)
      ? await tx.memberContact.findUnique({ where: { memberId }, select: { vehicle: true, hipassRegistered: true } })
      : null;
    fields.hipassRegistered = profileHipassValue(fields, prior);
    const { contact } = await tx.member.update({
      where: {
        id: memberId, treasurerFor: null, role: { not: 'DELETED' },
        contact: version ? { version } : null,
      },
      data: {
        contact: version ? { update: { ...fields, version: { increment: 1 } } } : { create: fields },
      },
      select: { contact: true },
    });
    return isAdmin(req) ? response({ contact, originTag: homeTag(contact) }) : forbidden();
  }
  const { eventId, version } = cmd;
  const old = await tx.tripSettlement.findUnique({ where: { eventId } });
  if ((old?.version ?? 0) !== version) return conflict();
  const saved = old ? tripSchema.parse(old.data) : null;
  let data;
  if (cmd.action === 'save') {
    if (saved?.locked || cmd.trip.paid.length || cmd.trip.paidDestination !== undefined) return conflict();
    data = cmd.trip;
    const eco = data.riders.some(r => r.mode === '자차' && r.road?.tollClass === 'eco');
    if (!old || eco) {
      const event = await tx.event.findUnique({
        where: { id: eventId }, select: { address: true, location: true, startAt: true, endAt: true },
      });
      if (!event || (!old && cmd.expectedDestination !== undefined && cmd.expectedDestination !== eventDestination(event)))
        return conflict();
      if (eco) {
        const plan = tollPlan(event);
        if (JSON.stringify(data.tollPlan) !== JSON.stringify(plan))
          return response({ error: '여행 날짜나 통행료 할인율이 변경되었습니다. 새로고침 후 확인하세요.' }, 409);
        data.tollPlan = plan;
      }
    }
    if (!eco) delete data.tollPlan;
    const previous = new Map(saved?.riders.map((r) => [r.memberId, r]));
    const requested = data.riders.map((r) => r.memberId);
    const members = await tx.member.findMany({
      where: { id: { in: requested } },
      select: {
        id: true, role: true, contact: { select: { memberId: true, address: true, vehicle: true, hipassRegistered: true } },
        treasurerFor: { select: { memberId: true } },
      },
    });
    if (members.length !== requested.length || members.some(({ id, role, treasurerFor }) =>
      (role === 'DELETED' && !previous.has(id)) ||
      (treasurerFor && (!previous.has(id) ||
        (requested.includes(treasurerFor.memberId) && !previous.has(treasurerFor.memberId)))),
    ))
      return response({ error: '참석자 목록을 확인하세요.' }, 400);
    const byId = new Map(members.map((m) => [m.id, m]));
    if (data.riders.some(r => r.mode === '자차' && r.road && byId.get(r.memberId)?.role !== 'DELETED' &&
      (r.road.tollClass ?? 'standard') !== vehicleTollClass(r))) {
      return response({ error: '차종이 변경되었습니다. 왕복 거리와 통행료를 다시 조회하세요.' }, 409);
    }
    for (const r of data.riders) {
      const member = byId.get(r.memberId)!;
      if (member.role === 'DELETED') {
        r.profileHipass = previous.get(r.memberId)?.profileHipass;
        continue;
      }
      const registered = driverHipass(r, member.contact);
      if (r.profileHipass !== undefined && r.profileHipass !== registered &&
          r.noEcoDiscount === undefined && r.tollOverride === undefined) {
        return response({ error: '회원의 하이패스 할인 등록 정보가 변경되었습니다. 통행료를 다시 확인해 주세요.' }, 409);
      }
      if (registered === undefined) {
        delete r.profileHipass;
        delete r.noEcoDiscount;
      } else r.profileHipass = registered;
    }
    if (data.riders.some((r) => {
      if (!r.road) return false;
      const member = byId.get(r.memberId)!;
      if (member.role !== 'DELETED') return r.road.originTag !== homeTag(member.contact);
      // Only the previously saved map result can survive deletion. Manual km remain editable.
      const prior = previous.get(r.memberId);
      return saved?.destination !== cmd.trip.destination ||
        JSON.stringify(prior?.waypoints ?? []) !== JSON.stringify(r.waypoints ?? []) ||
        JSON.stringify(prior?.road) !== JSON.stringify(r.road);
    })) {
      return response(
        { error: '집 주소가 변경되었습니다. 새로고침 후 도로 거리를 다시 조회하세요.' },
        409,
      );
    }
  } else {
    if (!saved?.locked) return conflict();
    data = saved;
    if (cmd.action === 'payment') {
      data.paid = data.paid.filter((k) => k !== cmd.key);
      if (cmd.paid) data.paid.push(cmd.key);
    } else {
      if (data.paid.length)
        return response(
          { error: '이미 송금한 내역을 확인하세요. 완료 표시가 있으면 수정할 수 없습니다.' },
          409,
        );
      if (data.paidDestination !== undefined) data = moveTrip(data, data.destination);
      else data.locked = false;
    }
  }
  const error = problem(data);
  if (error) return response({ error }, 400);
  if (!isAdmin(req)) return forbidden();
  if (!version) await tx.tripSettlement.create({ data: { eventId, data } });
  else {
    const result = await tx.tripSettlement.updateMany({
      where: { eventId, version },
      data: { data, version: { increment: 1 } },
    });
    if (!result.count) return conflict();
  }
  return response({ settlement: { data, version: version + 1 } });
}

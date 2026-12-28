import { forbidden, memberRequired, isAdmin, identity, privateJson } from '@/lib/admin';
import { transactionsForViewer } from '@/lib/public-ledger';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { activeParticipant, canParticipate, linkedLogins, previousResponders } from '@/lib/roster';
import { z } from 'zod';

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

export async function GET(req: NextRequest) {
  if (!identity(req)) return memberRequired();
  try {
    const events = await prisma.event.findMany({
      include: {
        rsvps: {
          include: { member: true },
        },
        transactions: {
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

    const admin = isAdmin(req);
    const links = await linkedLogins();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return privateJson({
      events: events.map(event => {
        const archived = previousResponders(links, event.rsvps, (event.endAt ?? event.startAt) < today);
        return {
          ...event,
          rsvps: event.rsvps.filter((r) => !archived.has(r.memberId)),
          previousRsvps: event.rsvps.filter((r) => archived.has(r.memberId)),
          transactions: transactionsForViewer(event.transactions, admin),
        };
      }),
      members,
    });
  } catch (error) {
    console.error('Schedule GET error:', error);
    return NextResponse.json({ error: '일정을 불러오지 못했습니다.' }, { status: 500 });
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

    if (action === 'create_event') {
      const parsed = eventFields.safeParse(body);
      if (!parsed.success) {
        const addressError = parsed.error.issues.some(issue => issue.path[0] === 'address');
        return privateJson({ error: addressError
          ? '여행지 주소는 250자 이내로 입력해 주세요. 지도 링크는 여행지 칸에 넣어 주세요.'
          : '일정 제목과 날짜, 장소를 확인해 주세요.' }, 400);
      }
      const { title, description, location, address, startAt, endAt } = parsed.data;
      if (endAt && Date.parse(endAt) < Date.parse(startAt))
        return privateJson({ error: '종료 일시가 시작 일시보다 빠릅니다.' }, 400);

      const event = await prisma.event.create({
        data: {
          title,
          description: description || null,
          location: location || null,
          address: address || null,
          startAt: new Date(startAt),
          endAt: endAt ? new Date(endAt) : null,
        },
      });

      return privateJson({ ok: true, event });
    }

    if (action === 'rsvp') {
      const { eventId, memberId, status } = body;
      if (memberId !== identity(req)?.id && !isAdmin(req)) return forbidden();
      if (!eventId || !memberId || !status) {
        return NextResponse.json({ error: '필수 파라미터가 누락되었습니다.' }, { status: 400 });
      }
      if (!(await canParticipate(memberId))) return forbidden();

      const rsvp = await prisma.eventRsvp.upsert({
        where: {
          eventId_memberId: { eventId, memberId },
        },
        update: { status },
        create: { eventId, memberId, status },
      });

      return NextResponse.json({ ok: true, rsvp });
    }

    return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  } catch {
    return privateJson({ error: '일정 처리 중 오류가 발생했습니다.' }, 500);
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: '일정 ID가 필요합니다.' }, { status: 400 });
    }

    if (await prisma.tripSettlement.findUnique({ where: { eventId: id } })) {
      return NextResponse.json({ error: '정산 기록이 있는 일정은 삭제할 수 없습니다.' }, { status: 409 });
    }
    await prisma.event.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Schedule DELETE error:', error);
    return NextResponse.json({ error: '일정 삭제에 실패했습니다.' }, { status: 500 });
  }
}

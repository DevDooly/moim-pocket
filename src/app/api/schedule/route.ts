import { forbidden, memberRequired, isAdmin, identity } from '@/lib/admin';
import { transactionsForViewer } from '@/lib/public-ledger';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { activeParticipant, canParticipate, linkedLogins, previousResponders } from '@/lib/roster';

export const dynamic = 'force-dynamic';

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
    return NextResponse.json({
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
  try {
    const body = await req.json();
    const { action } = body;

    if (action === 'create_event') {
      const { title, description, location, startAt, endAt } = body;
      if (!title || !startAt) {
        return NextResponse.json({ error: '일정 제목과 시작 일시는 필수입니다.' }, { status: 400 });
      }

      const event = await prisma.event.create({
        data: {
          title,
          description: description || null,
          location: location || null,
          startAt: new Date(startAt),
          endAt: endAt ? new Date(endAt) : null,
        },
      });

      return NextResponse.json({ ok: true, event });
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
  } catch (error) {
    console.error('Schedule POST error:', error);
    return NextResponse.json({ error: '일정 처리 중 오류가 발생했습니다.' }, { status: 500 });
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

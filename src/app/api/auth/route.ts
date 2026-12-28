import { adminSession, groupRequired, groupSession, isAdmin, isGroupVerified, isLive } from '@/lib/admin';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, pin } = body;

    if (action === 'logout') return adminSession(req, false);
    if (action === 'logout_all') return groupSession(req, false);
    const groupPin = (isLive(req) ? process.env.LIVE_GROUP_PIN : process.env.GROUP_PIN)?.trim();
    const adminPin = process.env.ADMIN_PIN?.trim();

    if (action === 'verify_group') {
      if (groupPin && typeof pin === 'string' && pin.trim() === groupPin) {
        return groupSession(req, true);
      }
      return NextResponse.json(
        { ok: false, message: '모임 입장 코드(PIN)가 올바르지 않습니다.' },
        { status: 401 }
      );
    }

    if (action === 'verify_admin') {
      if (!isGroupVerified(req)) return groupRequired();
      if (adminPin && typeof pin === "string" && pin.trim() === adminPin) {
        return adminSession(req, true);
      }
      return NextResponse.json(
        { ok: false, message: '총무 인증 코드가 올바르지 않습니다.' },
        { status: 401 }
      );
    }

    return NextResponse.json({ ok: false, message: '잘못된 요청입니다.' }, { status: 400 });
  } catch (error) {
    console.error('Auth API Error:', error);
    return NextResponse.json({ ok: false, message: '서버 오류가 발생했습니다.' }, { status: 500 });
  }
}

export function GET(req: NextRequest) {
  return NextResponse.json({ isAdmin: isAdmin(req), isGroupVerified: isGroupVerified(req) }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

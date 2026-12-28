import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

const state = globalThis as typeof globalThis & { adminSessions?: Map<string, number> };
const sessions = state.adminSessions ??= new Map<string, number>();
const cookie = 'moim_admin';
const lifetime = 8 * 3600;

export function isAdmin(req: NextRequest) {
  return (sessions.get(req.cookies.get(cookie)?.value ?? '') ?? 0) > Date.now();
}

export function adminSession(req: NextRequest, enabled: boolean) {
  sessions.delete(req.cookies.get(cookie)?.value ?? '');
  for (const [id, expires] of sessions) if (expires <= Date.now()) sessions.delete(id);
  const token = enabled ? randomBytes(32).toString('hex') : '';
  if (enabled) sessions.set(token, Date.now() + lifetime * 1000);
  const res = NextResponse.json({ ok: true, isAdmin: enabled });
  res.cookies.set(cookie, token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: enabled ? lifetime : 0,
    secure: req.nextUrl.protocol === 'https:',
  });
  return res;
}

export function forbidden() {
  return NextResponse.json({ error: '총무 인증이 필요합니다.' }, { status: 403 });
}

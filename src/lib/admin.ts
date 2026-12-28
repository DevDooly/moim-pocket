import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

const state = globalThis as typeof globalThis & {
  adminSessions?: Map<string, number>;
  groupSessions?: Map<string, number>;
};
const sessions = state.adminSessions ??= new Map<string, number>();
const groups = state.groupSessions ??= new Map<string, number>();
const cookie = 'moim_admin';
const groupCookie = 'moim_group';
const lifetime = 8 * 3600;
const groupLifetime = 30 * 24 * 3600;

export function isLive(req: NextRequest) {
  return req.headers.get('x-moim-deployment') === 'live';
}

function sessionKey(req: NextRequest, token: string) {
  return (isLive(req) ? 'live:' : 'direct:') + token;
}

export function isGroupVerified(req: NextRequest) {
  return (groups.get(sessionKey(req, req.cookies.get(groupCookie)?.value ?? '')) ?? 0) > Date.now();
}

export function isAdmin(req: NextRequest) {
  return isGroupVerified(req) && (sessions.get(sessionKey(req, req.cookies.get(cookie)?.value ?? '')) ?? 0) > Date.now();
}

function setSession(req: NextRequest, res: NextResponse, store: Map<string, number>, name: string, seconds: number, enabled: boolean) {
  store.delete(sessionKey(req, req.cookies.get(name)?.value ?? ''));
  for (const [id, expires] of store) if (expires <= Date.now()) store.delete(id);
  const token = enabled ? randomBytes(32).toString('hex') : '';
  if (enabled) store.set(sessionKey(req, token), Date.now() + seconds * 1000);
  res.cookies.set(name, token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: enabled ? seconds : 0,
    secure: isLive(req) || req.nextUrl.protocol === 'https:',
  });
  res.headers.set('Cache-Control', 'private, no-store');
}

export function adminSession(req: NextRequest, enabled: boolean) {
  const res = NextResponse.json({ ok: true, isAdmin: enabled });
  setSession(req, res, sessions, cookie, lifetime, enabled);
  return res;
}

export function groupSession(req: NextRequest, enabled: boolean) {
  const res = adminSession(req, false);
  setSession(req, res, groups, groupCookie, groupLifetime, enabled);
  return res;
}

export function groupRequired() {
  return NextResponse.json({ error: '모임 입장이 필요합니다.' }, { status: 403 });
}

export function forbidden() {
  return NextResponse.json({ error: '총무 인증이 필요합니다.' }, { status: 403 });
}

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

// The active participant is always the personal profile when a treasurer is linked.
// adminId is set by the server from the DB link, never by the client.
type Identity = { id: string; role: string; adminId?: string };
type Session = { groupUntil: number; memberUntil: number; member: Identity | null; admin: boolean };
type Bucket = { count: number; until: number };
const state = globalThis as typeof globalThis & {
  moimSessions?: Map<string, Session>;
  moimAttempts?: Map<string, Bucket>;
};
const sessions = state.moimSessions ??= new Map<string, Session>();
const attempts = state.moimAttempts ??= new Map<string, Bucket>();
const cookie = 'moim_group';
const lifetime = 30 * 24 * 3600;
const memberMs = 8 * 3600 * 1000;

export function isLive(req: NextRequest) {
  return req.headers.get('x-moim-deployment') === 'live';
}

function key(req: NextRequest, token = req.cookies.get(cookie)?.value ?? '') {
  return (isLive(req) ? 'live:' : 'direct:') + token;
}

function session(req: NextRequest) {
  const s = sessions.get(key(req));
  if (!s || s.groupUntil <= Date.now()) return null;
  if (s.memberUntil <= Date.now()) {
    s.member = null;
    s.admin = false;
  }
  return s;
}

export function isGroupVerified(req: NextRequest) {
  return !!session(req);
}

export function identity(req: NextRequest) {
  return session(req)?.member ?? null;
}

export function isAdmin(req: NextRequest) {
  const s = session(req);
  return !!s?.member?.adminId && s.admin;
}

export function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// Rotate the opaque cookie on each change of identity or privilege. An old
// cookie cannot be paired with a different member's group or admin session.
export function newSession(req: NextRequest, member: Identity | null, admin = false, leave = false) {
  const now = Date.now();
  const previous = session(req);
  sessions.delete(key(req));
  for (const [k, s] of sessions) if (s.groupUntil <= now) sessions.delete(k);
  const token = leave ? '' : randomBytes(32).toString('hex');
  const groupUntil = previous?.groupUntil ?? now + lifetime * 1000;
  const adminId = member?.role === 'ADMIN' ? member.id : member?.adminId;
  const adminEnabled = !!adminId && admin;
  if (!leave) sessions.set(key(req, token), {
    groupUntil, memberUntil: now + memberMs,
    member: member ? { id: member.id, role: member.role, adminId } : null, admin: adminEnabled,
  });
  const res = privateJson({ ok: true, isAdmin: adminEnabled, memberId: member?.id ?? null, canElevate: !!adminId });
  res.cookies.set(cookie, token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: leave ? 0 : Math.ceil((groupUntil - now) / 1000),
    secure: isLive(req) || req.nextUrl.protocol === 'https:',
  });
  return res;
}

export function revokeMember(id: string, rotating?: NextRequest) {
  const keep = rotating && key(rotating);
  for (const [k, s] of sessions) if (k !== keep && (s.member?.id === id || s.member?.adminId === id)) sessions.delete(k);
}

export function resetSessions() {
  sessions.clear();
}

export function groupRequired() {
  return privateJson({ error: '모임 입장이 필요합니다.' }, 403);
}

export function memberRequired() {
  return privateJson({ error: '개인 로그인이 필요합니다.' }, 403);
}

export function forbidden() {
  return privateJson({ error: '총무 인증이 필요합니다.' }, 403);
}

export function matchesCode(value: unknown, expected?: string) {
  if (!expected || typeof value !== 'string' || value.length > 100) return false;
  const provided = Buffer.from(value.trim());
  const code = Buffer.from(expected.trim());
  return code.length > 0 && provided.length === code.length && timingSafeEqual(provided, code);
}

// Limit both direct and Worker requests, including attempts via new group sessions.
export function allowAttempt(bucket: string, limit = 6, windowMs = 300_000) {
  const now = Date.now();
  const recent = attempts.get(bucket);
  if (recent && recent.until > now) return ++recent.count <= limit;
  if (attempts.size >= 2000) {
    for (const [id, b] of attempts) if (b.until <= now) attempts.delete(id);
    if (attempts.size >= 2000) return false;
  }
  attempts.set(bucket, { count: 1, until: now + windowMs });
  return true;
}

export function clearAttempts(bucket: string) {
  attempts.delete(bucket);
}

export function tooMany() {
  const message = '인증 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.';
  return privateJson({ ok: false, error: message, message }, 429);
}

export function checkAdminCode(pin: unknown) {
  if (!allowAttempt('admin')) return tooMany();
  if (!matchesCode(pin, process.env.ADMIN_PIN)) {
    const message = '총무 인증 코드가 올바르지 않습니다.';
    return privateJson({ ok: false, error: message, message }, 401);
  }
  clearAttempts('admin');
  return null;
}

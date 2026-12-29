import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from 'cloudflare:workers';
import { getDatabase, withWriteLease } from './prisma';

type Identity = { id: string; role: string; adminId?: string };
type State = {
  digest: string | null;
  member: Identity | null;
  admin: boolean;
  revoked: Set<string>;
};
const context = new AsyncLocalStorage<State>();
// Worker instances do not share object identity. Keep only six public place
// IDs in a short-lived browser cookie, scoped to this recommendation path.
export const lastGroupDraw = new WeakMap<object, string[]>();
const drawCookie = 'moim_previous';
const cookie = 'moim_group';
const lifetime = 8 * 60 * 60;

function digest(token: string) {
  if (!env.SESSION_SECRET) throw new Error('Missing demo SESSION_SECRET');
  return createHmac('sha256', env.SESSION_SECRET).update('session:' + token).digest('hex');
}

// A Worker may serve the next request in a different isolate. Store only a
// digest in D1, and recheck membership and the treasurer link at each request.
async function readSession(request: Request): Promise<State> {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)moim_group=([0-9a-f]{64})(?:;|$)/)?.[1];
  const state: State = { digest: null, member: null, admin: false, revoked: new Set() };
  if (!token) return state;
  const key = digest(token);
  const row = await getDatabase().prepare(`
    SELECT s.memberId, s.adminId, s.isAdmin, m.role
    FROM DemoSession s
    LEFT JOIN Member m ON m.id = s.memberId
    LEFT JOIN Member a ON a.id = s.adminId
    LEFT JOIN TreasurerLink l ON l.adminId = a.id
    WHERE s.digest = ? AND s.expires > ?
      AND (s.memberId IS NULL OR (m.isActive = 1 AND m.role IN ('ADMIN','MEMBER')))
      AND (s.adminId IS NULL OR (a.isActive = 1 AND a.role = 'ADMIN' AND COALESCE(l.memberId, a.id) = m.id))
  `).bind(key, Date.now()).first<{ memberId: string | null; adminId: string | null; isAdmin: number; role: string }>();
  if (!row) return state;
  state.digest = key;
  if (row.memberId) state.member = { id: row.memberId, role: row.role, adminId: row.adminId ?? undefined };
  state.admin = !!row.adminId && !!row.isAdmin;
  return state;
}

// The shared routes call revokeMember synchronously. Flush these invalidations
// before issuing a new session, or before returning the API response.
function invalidations(state: State) {
  return [...state.revoked].map(id => getDatabase().prepare(
    'DELETE FROM DemoSession WHERE memberId = ? OR adminId = ?'
  ).bind(id, id));
}

export async function withDemoSession(request: Request, handle: () => Promise<Response>) {
  const url = new URL(request.url);
  let path: string;
  try { path = decodeURIComponent(url.pathname).replace(/\/{2,}/g, '/').replace(/\/$/, ''); }
  catch { return privateJson({ error: '잘못된 주소입니다.' }, 400); }
  if (!path.startsWith('/api/')) return handle();
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const origin = request.headers.get('origin');
  if (write && ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site')) {
    return forbidden();
  }
  const state = await readSession(request);
  // Optional, demo-specific token: only a file POST can enter through the webhook.
  if (path === '/api/import/kakao' && request.method === 'POST' && isImportWebhook(request)) {
    return context.run(state, () => withWriteLease(handle));
  }
  if (path !== '/api/auth') {
    if (!state.digest) return groupRequired();
    if (!state.member && !['/api/bootstrap', '/api/profile', '/api/profile/address'].includes(path)) return memberRequired();
    const adminOnly = /^\/api\/(settlement|backup|import|settings\/member|recommend\/tour\/key)(\/|$)/.test(path)
      || (write && ['/api/ledger', '/api/settings'].includes(path));
    if (adminOnly && !state.admin) return forbidden();
    if (write && (path === '/api/settings' || path === '/api/profile')) {
      const body = await request.clone().json().catch(() => null) as Record<string, unknown> | null;
      const sample = (id: unknown) => typeof id === 'string' && /^demo-(admin|member-[abc])$/.test(id);
      if (body && (
        (body.action === 'change_pin' && sample(state.member?.id)) ||
        (body.action === 'reset_pin' && sample(body.memberId)) ||
        (body.action === 'delete_member' && sample(body.id)) ||
        (body.action === 'update_member' && sample(body.id) && (body.isActive === false || body.role !== undefined))
      )) return privateJson({ error: '기본 체험 계정은 PIN, 권한, 활동 상태를 바꿀 수 없어요. 새 가상 회원으로 체험해 주세요.' }, 403);
    }
  }
  return context.run(state, async () => {
    const serialize = write && /^\/api\/(polls|profile|schedule|settings|settings\/member|ledger|settlement|backup|import\/kakao)$/.test(path);
    try {
      const owner = path === '/api/recommend' ? state.member : null;
      const prior = owner && request.headers.get('cookie')?.match(/(?:^|;\s*)moim_previous=(\d{1,16}(?:-\d{1,16}){0,5})(?:;|$)/)?.[1];
      if (owner && prior) lastGroupDraw.set(owner, prior.split('-'));
      const response = await (serialize ? withWriteLease(handle) : handle());
      const ids = owner && lastGroupDraw.get(owner);
      if (ids?.length && response.ok) {
        const secure = url.protocol === 'https:' ? '; Secure' : '';
        response.headers.append('Set-Cookie', `${drawCookie}=${ids.join('-')}; Path=/api/recommend; HttpOnly; SameSite=Lax; Max-Age=1800${secure}`);
      }
      return response;
    } finally {
      if (state.revoked.size) await getDatabase().batch(invalidations(state));
    }
  });
}

export function isImportWebhook(req: Request) {
  const key = env.KAKAO_WEBHOOK_TOKEN;
  if (!key || key.length < 32) return false;
  const supplied = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + key);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function isLive(_request: Request) { return false; }
export function isGroupVerified(_request: Request) { return !!context.getStore()?.digest; }
export function identity(_request: Request) { return context.getStore()?.member ?? null; }
export function isAdmin(_request: Request) { return !!context.getStore()?.admin; }

export async function newSession(req: Request, member: Identity | null, admin = false, leave = false) {
  const state = context.getStore();
  if (!state) return forbidden();
  const adminId = member?.role === 'ADMIN' ? member.id : member?.adminId;
  const isAdmin = !!adminId && admin;
  const now = Date.now();
  const token = leave ? '' : randomBytes(32).toString('hex');
  const db = getDatabase();
  const changes = invalidations(state);
  changes.push(db.prepare('DELETE FROM DemoSession WHERE expires <= ?').bind(now));
  if (state.digest) changes.push(db.prepare('DELETE FROM DemoSession WHERE digest = ?').bind(state.digest));
  if (!leave) changes.push(db.prepare(
    'INSERT INTO DemoSession (digest, expires, memberId, adminId, isAdmin) VALUES (?, ?, ?, ?, ?)'
  ).bind(digest(token), now + lifetime * 1000, member?.id ?? null, adminId ?? null, Number(isAdmin)));
  await db.batch(changes);
  state.revoked.clear();
  const response = privateJson({ ok: true, isAdmin, memberId: member?.id ?? null, canElevate: !!adminId });
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  response.headers.set('Set-Cookie', `${cookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${leave ? 0 : lifetime}${secure}`);
  return response;
}

export function revokeMember(id: string, _rotating?: Request) {
  context.getStore()?.revoked.add(id);
}

export function privateJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
export function groupRequired() { return privateJson({ error: '모임 입장이 필요합니다.' }, 403); }
export function memberRequired() { return privateJson({ error: '개인 로그인이 필요합니다.' }, 403); }
export function forbidden() { return privateJson({ error: '권한이 없는 요청입니다.' }, 403); }

// Both shared codes are advertised on the demo login screen.
export function matchesCode(pin: unknown, expected?: string) {
  return typeof pin === 'string' && !!expected && pin.trim() === expected;
}
export function checkAdminCode(pin: unknown) {
  const message = '데모 총무 코드를 확인해주세요.';
  return matchesCode(pin, '9999') ? null : privateJson({ ok: false, message, error: message }, 401);
}

const attempts = new Map<string, { count: number; until: number }>();
export function allowAttempt(bucket: string, limit = 6, windowMs = 300_000) {
  const now = Date.now();
  const recent = attempts.get(bucket);
  if (recent && recent.until > now) return ++recent.count <= limit;
  if (attempts.size >= 2000) {
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    if (attempts.size >= 2000) return false;
  }
  attempts.set(bucket, { count: 1, until: now + windowMs });
  return true;
}
export function clearAttempts(bucket: string) { attempts.delete(bucket); }
export function tooMany() {
  const message = '인증 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.';
  return privateJson({ ok: false, error: message, message }, 429);
}

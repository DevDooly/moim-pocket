// Mutates an isolated, disposable DB. Run inside the test app container with
// TEST_COPY=yes and the app's GROUP_PIN, ADMIN_PIN and PORT in the environment.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');

const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const denied = [400, 401, 403, 409];
const suffix = randomBytes(4).toString('hex');
const reserved = new Set([GROUP_PIN, ADMIN_PIN]);
function pin() {
  let value;
  do value = String(randomInt(100000, 1000000)); while (reserved.has(value));
  reserved.add(value);
  return value;
}

function fixture(n, useRealName = false) {
  const realName = '테스트이름' + suffix + n;
  return {
    nickname: useRealName ? realName : 'test-' + suffix + '-' + n, realName,
    address: '비공개주소 ' + suffix + n, region: '', phone: '010-0000-200' + n,
    bank: '비공개은행' + n, holder: '비공개예금주' + n, account: '000-000-00000' + n,
    vehicle: n === 2 ? '' : '비공개차종' + n,
  };
}
const first = fixture(1), second = fixture(2, true), edited = fixture(3, true);
const secrets = [first, second, edited].flatMap(({ nickname, region, realName, ...fields }) =>
  [realName === nickname ? '' : realName, ...Object.values(fields)]).filter(Boolean);

function localOrigin() {
  assert(TEST_COPY === 'yes', 'Refusing to change data without TEST_COPY=yes');
  assert(GROUP_PIN && ADMIN_PIN, 'Missing app PIN environment');
  assert(/^\d{1,5}$/.test(PORT), 'Invalid PORT');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

function client(origin, cookies = new Map()) {
  async function call(path, body, expected = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: [...cookies.values()].join('; ') },
      body: body && JSON.stringify(body),
    });
    const label = path + (body ? ' ' + body.action : '');
    assert([].concat(expected).includes(res.status), label + ' returned HTTP ' + res.status);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const name = pair.split('=')[0];
      assert(/;\s*HttpOnly/i.test(cookie) && /;\s*SameSite=Strict/i.test(cookie), 'Unsafe cookie');
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) cookies.delete(name);
      else cookies.set(name, pair);
    }
    if (path.startsWith('profile') || path === 'auth') {
      assert(/no-store/i.test(res.headers.get('cache-control')), label + ' can be cached');
    }
    const raw = await res.text();
    assert(!/"(?:pinHash|credential|password|pin|salt|temporaryUntil)"\s*:|v1:[a-f0-9]{32}:/i.test(raw),
      label + ' exposed credentials');
    if (!res.ok || (!path.startsWith('profile') && path !== 'settlement') || body) {
      assert(!secrets.some(value => raw.includes(value)), label + ' exposed private fields');
    }
    return JSON.parse(raw);
  }
  return {
    get: (path, status) => call(path, undefined, status),
    auth: (action, pin, status) => call('auth', { action, pin }, status),
    post: (body, status) => call('profile', body, status),
    snapshot: () => client(origin, new Map(cookies)),
  };
}

function checkProfile(data, expected) {
  assert(data.member.name === expected.nickname, 'Unexpected public nickname');
  for (const [field, value] of Object.entries(expected)) {
    if (field !== 'nickname') assert(data.contact[field] === value, 'Mismatch in private ' + field);
  }
}

async function main() {
  const origin = localOrigin();
  const a = client(origin), b = client(origin), admin = client(origin);
  const pinA = pin(), pinB = pin(), changed = pin();
  await a.get('profile', 403);
  for (const user of [a, b, admin]) await user.auth('verify_group', GROUP_PIN);
  const roster = await admin.get('bootstrap');
  assert(!roster.summary, 'Group-only session received a dashboard summary');
  const manager = roster.members.find(m => m.isActive && m.role === 'ADMIN');
  assert(manager, 'Fixture needs an active administrator');
  await admin.get('profile', 403);
  await admin.auth('verify_admin', ADMIN_PIN, 403);
  const stale = a.snapshot();
  await a.post({ action: 'register', ...first, pin: pinA, role: 'ADMIN' }, 400);
  await a.post({ action: 'register', ...first, pin: pinA });
  await stale.get('bootstrap', 403);
  await b.post({ action: 'register', ...second, nickname: first.nickname, pin: pinB }, 409);
  await b.post({ action: 'register', ...second, pin: pinB });
  const pa = await a.get('profile'), pb = await b.get('profile');
  checkProfile(pa, first);
  checkProfile(pb, second);
  assert(pa.member.id !== pb.member.id && pa.member.role === 'MEMBER' && pb.member.role === 'MEMBER',
    'Registrations must create separate regular members');
  await a.get('profile?memberId=' + encodeURIComponent(pb.member.id), 403);
  await a.post({ action: 'change_pin', expectedMemberId: pb.member.id, oldPin: pinB, pin: changed }, 403);
  await a.auth('verify_admin', ADMIN_PIN, 403);
  await a.get('settlement', 403);
  await a.get('backup', 403);
  await a.post({ action: 'reset_pin', memberId: pb.member.id }, denied);
  const update = { action: 'update', ...edited, version: pa.contact.version, expectedMemberId: pa.member.id };
  await a.post({ ...update, expectedMemberId: pb.member.id }, denied);
  await a.post({ ...update, role: 'ADMIN' }, denied);
  await a.post({ ...update, memberId: pb.member.id }, denied);
  await a.post(update);
  await a.post({ ...update, ...first }, 409);
  checkProfile(await a.get('profile'), edited);
  checkProfile(await b.get('profile'), second);
  const names = (await admin.get('bootstrap')).members;
  for (const [member, profile] of [[pa.member, edited], [pb.member, second]]) {
    const entry = names.find(m => m.id === member.id);
    assert(entry?.name === profile.realName, 'Registration and edits must allow real names as nicknames');
    assert(!('realName' in entry || 'contact' in entry), 'Group roster exposed private fields');
  }
  for (const path of ['bootstrap', 'settings', 'ledger', 'board', 'polls', 'schedule', 'gallery']) {
    const shared = await b.get(path);
    // Only the event itself may have a destination address, never an attendee or uploader.
    const events = new Set([
      ...(shared.events ?? []), shared.summary?.upcomingEvent,
      ...(shared.summary?.recentTransactions ?? []).map(tx => tx.event),
      ...(shared.transactions ?? []).map(tx => tx.event),
      ...(shared.albums ?? []).map(album => album.event),
    ]);
    const visible = JSON.stringify(shared, function (key, value) {
      return key === 'address' && events.has(this) && (value === null || typeof value === 'string')
        ? undefined : value;
    });
    assert(!/"(?:realName|phone|address|vehicle|holder|account|contact)"\s*:/.test(visible),
      path + ' included contact fields');
  }
  console.log('PASS registration, read/write isolation, shared routes and version conflicts');

  const beforeLogout = b.snapshot();
  await b.auth('logout_member');
  await beforeLogout.get('profile', 403);
  await b.get('profile', 403);
  await b.post({ action: 'login', memberId: pa.member.id, pin: pinB }, 401);
  await b.post({ action: 'login', memberId: pb.member.id, pin: pinB });
  const beforeChange = b.snapshot();
  await b.post({ action: 'change_pin', expectedMemberId: pb.member.id, oldPin: pinB, pin: changed });
  await beforeChange.get('profile', 403);
  await b.auth('logout_member');
  await b.post({ action: 'login', memberId: pb.member.id, pin: pinB }, 401);
  await b.post({ action: 'login', memberId: pb.member.id, pin: changed });
  await admin.post({ action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  if (!(await admin.get('auth')).isAdmin) await admin.auth('verify_admin', ADMIN_PIN);
  const settlement = await admin.get('settlement');
  for (const [member, profile] of [[pa.member, edited], [pb.member, second]]) {
    const record = settlement.people.find(m => m.id === member.id);
    checkProfile({ member: record, contact: record.contact }, profile);
  }
  const elevated = admin.snapshot();
  await admin.auth('logout');
  await elevated.get('settlement', 403);
  await admin.get('settlement', 403);
  await admin.auth('verify_admin', ADMIN_PIN);
  const reset = await admin.post({ action: 'reset_pin', memberId: pa.member.id });
  assert(/^\d{6}$/.test(reset.temporaryPin), 'No temporary PIN returned');
  reserved.add(reset.temporaryPin);
  await a.get('profile', 403);
  await a.auth('verify_group', GROUP_PIN);
  await a.post({ action: 'login', memberId: pa.member.id, pin: pinA }, 401);
  const login = { action: 'login', memberId: pa.member.id, pin: reset.temporaryPin };
  assert((await a.post(login, 428)).requiresChange, 'Temporary login must prompt for replacement');
  await a.get('profile', 403);
  await a.post({ ...login, newPin: pin() });
  checkProfile(await a.get('profile'), edited);
  await a.auth('logout_member');
  await a.post(login, 401);
  for (const user of [a, b, admin]) {
    const before = user.snapshot();
    await user.auth('logout_all');
    await before.get('bootstrap', 403);
    assert(!(await user.get('auth')).isGroupVerified, 'Logout retained session');
  }
  console.log('PASS personal PIN changes, treasurer access, reset, session rotation and logout');
}

main().catch(err => {
  console.error('Profile smoke failed:', err instanceof assert.AssertionError ? err.message : err.name);
  process.exitCode = 1;
});

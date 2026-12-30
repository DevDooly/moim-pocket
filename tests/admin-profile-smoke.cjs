// Mutates one disposable member. Run only against an isolated app and database copy.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const endpoint = 'settings/member';

function localOrigin() {
  assert(TEST_COPY === 'yes', 'Refusing to change data without TEST_COPY=yes');
  assert(GROUP_PIN && ADMIN_PIN && /^\d{1,5}$/.test(PORT), 'Missing test app configuration');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

function client(origin) {
  const cookies = new Map();
  async function call(path, body, expected = 200) {
    const action = (body ? 'POST ' : 'GET ') + path.split('?')[0];
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...cookies.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert([].concat(expected).includes(res.status), action + ' returned HTTP ' + res.status);
    for (const cookie of res.headers.getSetCookie()) {
      assert(/;\s*HttpOnly/i.test(cookie) && /;\s*SameSite=Strict/i.test(cookie), 'Unsafe cookie');
      const pair = cookie.split(';')[0], name = pair.split('=')[0];
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) cookies.delete(name);
      else cookies.set(name, pair);
    }
    if (path.startsWith(endpoint) || path === 'profile')
      assert(/no-store/i.test(res.headers.get('cache-control')), action + ' can be cached');
    const raw = await res.text();
    assert(!/"(?:pinHash|credential|password|pin|temporaryPin|temporaryUntil)"\s*:|v1:[a-f0-9]{32}:/i.test(raw),
      action + ' exposed credentials');
    const data = JSON.parse(raw);
    if (!res.ok || path === 'bootstrap' || path === 'settings' || path === 'auth') {
      const visible = path === 'bootstrap' && res.ok ? JSON.stringify(data, function (key, value) {
        if (key === 'address' && (value === null || typeof value === 'string') &&
          (this === data.summary?.upcomingEvent || data.summary?.recentTransactions?.some(tx => this === tx.event)))
          return undefined;
        return value;
      }) : raw;
      assert(!/"(?:realName|contact|phone|address|account|holder|vehicle|hipassRegistered)"\s*:/.test(visible),
        action + ' exposed private fields');
    }
    return data;
  }
  return {
    get: (path, status) => call(path, null, status),
    post: call,
    auth: (action, pin) => call('auth', { action, pin }),
  };
}

function checkProfile({ member, contact }, id, fields, version, adminView = false) {
  assert(member.id === id && member.role === 'MEMBER', 'Target identity or role changed');
  if (adminView) assert(member.isActive === true, 'Target is no longer active');
  assert(member.name === fields.nickname, 'Nickname mismatch');
  assert(contact.version === version, 'Unexpected contact version');
  for (const [key, value] of Object.entries(fields)) {
    if (key !== 'nickname') assert(contact[key] === value, 'Mismatch in ' + key);
  }
}

async function main() {
  const origin = localOrigin(), admin = client(origin), user = client(origin);
  const suffix = randomBytes(5).toString('hex');
  const initial = {
    nickname: 'qa-' + suffix, realName: 'Test ' + suffix, phone: '010-0000-0001',
    address: 'Test address ' + suffix, region: '', bank: 'KB국민은행',
    account: '000-000-00001', holder: 'Test One', vehicle: '테슬라 2025년식 Model Y Premium RWD [KEA:441157719]', hipassRegistered: true,
  };
  const edited = {
    nickname: 'edited-' + suffix, realName: 'Edited ' + suffix, phone: '010-0000-0002',
    address: 'Updated address ' + suffix, region: '서울', bank: 'NH농협은행',
    account: '000-000-00002', holder: 'Test Two', vehicle: '넥쏘', hipassRegistered: false,
  };
  let pin;
  do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
  // A single registration and two group sessions keep this cheap after the other smoke tests.
  await user.auth('verify_group', GROUP_PIN);
  await user.post('profile', { action: 'register', ...initial, pin });
  const original = await user.get('profile');
  const id = original.member.id, version = original.contact.version;
  const read = endpoint + '?id=' + encodeURIComponent(id);
  const update = { memberId: id, version, expectedNickname: initial.nickname, ...edited };
  checkProfile(original, id, initial, version);

  await admin.get(read, 403);
  await admin.post(endpoint, update, 403);
  await admin.auth('verify_group', GROUP_PIN);
  await admin.get(read, 403);
  await admin.post(endpoint, update, 403);
  const manager = (await admin.get('bootstrap')).members.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  await user.get(read, 403);
  await user.get(endpoint + '?id=' + encodeURIComponent(manager.id), 403);
  await user.post(endpoint, update, 403);
  await admin.post('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert((await admin.get('auth')).isAdmin, 'Treasurer login failed');
  checkProfile(await admin.get(read), id, initial, version, true);

  const alternatePin = (pin[0] === '1' ? '2' : '1') + pin.slice(1);
  for (const field of [{ pin: alternatePin }, { role: 'ADMIN' }, { isActive: false }]) {
    await admin.post(endpoint, { ...update, ...field }, [400, 403]);
  }
  checkProfile(await admin.get(read), id, initial, version, true);
  const saved = await admin.post(endpoint, update);
  checkProfile(saved, id, edited, version + 1, true);
  checkProfile(await admin.get(read), id, edited, version + 1, true);
  checkProfile(await user.get('profile'), id, edited, version + 1);
  for (const path of ['bootstrap', 'settings']) {
    const entry = (await user.get(path)).members.find(m => m.id === id);
    assert(entry?.name === edited.nickname, 'Public nickname was not refreshed');
  }
  console.log('PASS admin-only profile editing, private contact and public nickname consistency');

  // Check both concurrency guards independently, then a stale self-service edit.
  await admin.post(endpoint, { ...update, ...initial, expectedNickname: edited.nickname }, 409);
  await admin.post(endpoint, { ...update, ...initial, version: version + 1 }, 409);
  await user.post('profile', { action: 'update', expectedMemberId: id, version, ...initial }, 409);
  checkProfile(await admin.get(read), id, edited, version + 1, true);
  await user.auth('logout_member');
  await user.post('profile', { action: 'login', memberId: id, pin });
  checkProfile(await user.get('profile'), id, edited, version + 1);
  const auth = await user.get('auth');
  assert(!auth.isAdmin && !auth.canElevate, 'Editing granted admin permissions');

  await admin.auth('logout');
  assert(!(await admin.get('auth')).isAdmin, 'Treasurer did not leave admin mode');
  await admin.get(read, 403);
  await admin.post(endpoint, { ...update, ...initial, expectedNickname: edited.nickname, version: version + 1 }, 403);
  checkProfile(await user.get('profile'), id, edited, version + 1);
  const enrolled = { ...edited, hipassRegistered: true };
  await user.post('profile', { action: 'update', expectedMemberId: id, version: version + 1, ...enrolled });
  checkProfile(await user.get('profile'), id, enrolled, version + 2);
  const { hipassRegistered, ...legacy } = edited;
  await user.post('profile', { action: 'update', expectedMemberId: id, version: version + 2, ...legacy });
  checkProfile(await user.get('profile'), id, enrolled, version + 3);
  await user.post('profile', { action: 'update', expectedMemberId: id, version: version + 3, ...enrolled, vehicle: '하이브리드' });
  checkProfile(await user.get('profile'), id, { ...edited, vehicle: '하이브리드' }, version + 4);
  console.log('PASS private EV and hydrogen registration, legacy profile edits and hybrid exclusion');
  for (const session of [user, admin]) await session.auth('logout_all');
  console.log('PASS stale edit rejection, unchanged PIN and role, denied access in ordinary mode');
}

main().catch(err => {
  console.error('Admin profile smoke failed:', err instanceof assert.AssertionError ? err.message : err.name);
  process.exitCode = 1;
});

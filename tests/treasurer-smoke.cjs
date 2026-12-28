// Mutates a disposable database copy. Run only inside the isolated test app
// with TEST_COPY=yes and that app's GROUP_PIN, ADMIN_PIN and PORT.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');

const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const rejected = [400, 401, 403, 404, 409];
const used = new Set([GROUP_PIN, ADMIN_PIN]);
function freshPin() {
  let pin;
  do pin = String(randomInt(100000, 1000000)); while (used.has(pin));
  used.add(pin);
  return pin;
}

function localOrigin() {
  assert(TEST_COPY === 'yes', 'Refusing to change data without TEST_COPY=yes');
  assert(GROUP_PIN && ADMIN_PIN && /^\d{1,5}$/.test(PORT), 'Missing test app configuration');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

function client(origin, jar = new Map()) {
  async function call(path, body, expected = 200) {
    const label = path + (body ? ' ' + body.action : '');
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert([].concat(expected).includes(res.status), label + ' returned HTTP ' + res.status);
    for (const cookie of res.headers.getSetCookie()) {
      assert(/;\s*HttpOnly/i.test(cookie) && /;\s*SameSite=Strict/i.test(cookie), 'Unsafe cookie');
      const pair = cookie.split(';')[0], name = pair.split('=')[0];
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, pair);
    }
    const raw = await res.text();
    assert(!/"(?:pinHash|credential|pin|temporaryUntil)"\s*:|v1:[a-f0-9]{32}:/i.test(raw),
      label + ' exposed credentials');
    const data = JSON.parse(raw);
    if (!res.ok || body || ['settings', 'auth', 'bootstrap'].includes(path)) {
      const visible = path === 'bootstrap' && res.ok ? JSON.stringify(data, function (key, value) {
        if (key === 'address' && (value === null || typeof value === 'string') &&
          (this === data.summary?.upcomingEvent || data.summary?.recentTransactions?.some(tx => this === tx.event)))
          return undefined;
        return value;
      }) : raw;
      assert(!/"(?:realName|contact|phone|vehicle|address|holder|account)"\s*:/.test(visible),
        label + ' exposed private fields');
    }
    return data;
  }
  return {
    get: (path, status) => call(path, null, status),
    post: call,
    async rotate(path, body) {
      const previous = client(origin, new Map(jar));
      assert((await call(path, body)).ok, body.action + ' did not succeed');
      await previous.get('profile', 403);
      await previous.get('settlement', 403);
    },
  };
}

const login = ({ id, pin }) => ({ action: 'login', memberId: id, pin });
const link = ({ id }) => ({ action: 'link_treasurer', memberId: id });
const unlink = { action: 'unlink_treasurer' };
const elevate = { action: 'verify_admin', pin: ADMIN_PIN };
const group = { action: 'verify_group', pin: GROUP_PIN };
const deactivate = ({ id }) => ({ action: 'update_member', id, isActive: false });

async function register(origin) {
  const user = client(origin), pin = freshPin(), suffix = randomBytes(5).toString('hex');
  const nickname = 'member-' + suffix;
  const contact = {
    realName: 'Test ' + suffix, phone: '010-0000-1234', address: 'Address ' + suffix, region: '',
    bank: 'Bank ' + suffix, account: '000-000-0000', holder: 'Holder ' + suffix, vehicle: 'Car ' + suffix,
  };
  await user.post('auth', group);
  await user.post('profile', { action: 'register', nickname, ...contact, pin });
  const { member } = await user.get('profile');
  assert(member.role === 'MEMBER' && member.name === nickname, 'Registration did not create a regular member');
  return { user, id: member.id, pin, nickname, contact };
}

async function checkMode(user, person, admin, canElevate) {
  const auth = await user.get('auth');
  assert(auth.isAdmin === admin && auth.memberId === person.id, 'Unexpected privilege or member identity');
  if (canElevate !== undefined) assert(auth.canElevate === canElevate, 'Wrong elevation permission');
  const { member, contact } = await user.get('profile');
  assert(member.id === person.id && member.name === person.nickname, 'Unexpected profile identity');
  for (const [key, value] of Object.entries(person.contact)) {
    assert(contact[key] === value, 'Profile changed during mode switch: ' + key);
  }
  const settings = await user.get('settings');
  if (!admin) {
    assert(!('treasurerMemberId' in settings), 'Treasurer mapping disclosed to regular member');
    await user.get('settlement', 403);
    await user.get('backup', 403);
    await user.post('settings', unlink, 403);
  } else {
    await user.get('settlement');
  }
  return settings;
}

async function main() {
  const origin = localOrigin(), admin = client(origin), other = client(origin);
  await admin.get('settings', 403);
  await admin.post('settings', unlink, 403);
  await admin.post('auth', group);
  await admin.post('settings', unlink, 403);
  const manager = (await admin.get('bootstrap')).members.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  const original = { id: manager.id, pin: ADMIN_PIN, nickname: manager.name };
  await admin.post('profile', login(original));
  original.contact = (await admin.get('profile')).contact;
  const initial = await checkMode(admin, original, true);
  assert(initial.treasurerMemberId === null, 'Fixture needs an unlinked treasurer');

  const a = await register(origin), b = await register(origin), inactive = await register(origin);
  await other.post('settings', link(a), 403);
  await a.user.post('settings', link(a), 403);
  await a.user.post('auth', elevate, 403);
  await admin.post('settings', deactivate(inactive));
  await inactive.user.get('profile', 403);
  await admin.post('settings', link(inactive), rejected);
  await admin.post('settings', link(original), rejected);
  await admin.post('settings', { action: 'link_treasurer' }, 400);
  await admin.post('settings', link({ id: 'missing-' + randomBytes(5).toString('hex') }), rejected);
  await admin.post('settings', { ...link(a), pin: a.pin }, 400);
  assert((await admin.get('settings')).treasurerMemberId === null, 'Rejected link changed the mapping');
  console.log('PASS access checks, missing or ineligible member and unexpected PIN rejection');

  await admin.rotate('settings', link(a));
  const linked = await checkMode(admin, a, true);
  assert(linked.treasurerMemberId === a.id, 'Missing treasurer mapping');
  const hasOnlyProfile = list => !list.some(m => m.id === original.id) && list.filter(m => m.id === a.id).length === 1;
  assert(hasOnlyProfile((await admin.get('bootstrap')).members), 'Duplicate dashboard identity');
  assert(hasOnlyProfile((await admin.get('ledger')).members), 'Duplicate dues identity');
  assert(hasOnlyProfile((await admin.get('settlement')).people.filter(m => m.isActive)), 'Duplicate settlement identity');
  assert(!linked.members.some(m => m.id === original.id) && linked.members.filter(m => m.id === a.id).length === 1,
    'Linked treasurer counted twice in settings');
  await admin.post('settings', deactivate(original), rejected);
  await admin.post('settings', deactivate(a), rejected);
  await other.post('auth', group);
  await other.post('settings', link(b), 403);
  const roster = await other.get('bootstrap');
  assert(!('treasurerMemberId' in roster) && [original, a, b].every(p => roster.members.some(m => m.id === p.id)),
    'Group-only login choices are incomplete or disclose the treasurer mapping');
  await other.post('profile', login(original));
  await checkMode(other, a, true);
  await admin.rotate('auth', { action: 'logout' });
  await checkMode(admin, a, false, true);
  await admin.post('settings', link(b), 403);
  await admin.rotate('auth', { action: 'logout_member' });
  await admin.get('profile', 403);
  await admin.post('profile', login(a));
  await checkMode(admin, a, false, true);
  const manageB = 'settings/member?id=' + encodeURIComponent(b.id);
  await admin.get(manageB, 403);
  await admin.post('auth', { ...elevate, pin: freshPin() }, 401);
  await checkMode(admin, a, false, true);
  await admin.get(manageB, 403);
  await admin.rotate('auth', elevate);
  const elevated = await checkMode(admin, a, true, true);
  assert(elevated.treasurerMemberId === a.id, 'Elevation changed the linked member');
  const managed = await admin.get(manageB);
  assert(managed.member.id === b.id && managed.member.name === b.nickname &&
    managed.contact.realName === b.contact.realName, 'Elevated member could not access member management');
  console.log('PASS personal login, denied elevation, same-member elevation and member management access');

  await admin.post('settings', { ...link(b), pin: b.pin }, 400);
  assert((await admin.get('settings')).treasurerMemberId === a.id, 'Failed replacement lost existing link');
  await admin.rotate('settings', link(b));
  assert((await checkMode(admin, b, true)).treasurerMemberId === b.id, 'Replacement not applied');
  await other.get('settlement', 403);
  await other.post('auth', group);
  await other.post('profile', login(a));
  await checkMode(other, a, false, false);
  await other.post('auth', elevate, 403);
  const nickname = 'nopin-' + randomBytes(5).toString('hex');
  const { member } = await admin.post('settings', { action: 'add_member', name: nickname });
  assert(member.isActive && member.role === 'MEMBER', 'Expected an active member without a PIN');
  const noPin = { id: member.id, nickname, contact: {} };
  await admin.rotate('settings', link(noPin));
  const replacement = await checkMode(admin, noPin, true, true);
  assert(replacement.treasurerMemberId === noPin.id, 'Could not link a member without a PIN');
  await admin.rotate('auth', { action: 'logout' });
  await checkMode(admin, noPin, false, true);
  await admin.post('settings', link(a), 403);
  await admin.rotate('auth', elevate);
  await checkMode(admin, noPin, true, true);
  await admin.rotate('settings', unlink);
  const restored = await checkMode(admin, original, true);
  assert(restored.treasurerMemberId === null && restored.members.some(m => m.id === original.id),
    'Unlink did not restore the original treasurer');
  console.log('PASS PIN-less member replacement, mode switching, treasurer reauthentication and unlink');
  await other.post('auth', { action: 'logout_member' });
  await other.post('profile', login(b));
  await checkMode(other, b, false, false);
  await other.post('auth', elevate, 403);
  const personal = {
    action: 'register_treasurer', ...a.contact, nickname: 'new-' + randomBytes(5).toString('hex'), pin: freshPin(),
  };
  await other.post('profile', personal, 403);
  await admin.rotate('profile', personal);
  const created = { id: (await admin.get('auth')).memberId, ...personal, contact: a.contact };
  await checkMode(admin, created, true, true);
  await admin.post('profile', personal, 403);
  await admin.rotate('auth', { action: 'logout' });
  await checkMode(admin, created, false, true);
  await admin.rotate('auth', { action: 'logout_member' });
  await admin.post('profile', login(created));
  await checkMode(admin, created, false, true);
  await admin.rotate('auth', elevate);
  await admin.rotate('settings', unlink);
  await checkMode(admin, original, true);
  for (const user of [admin, other, a.user, b.user, inactive.user]) await user.post('auth', { action: 'logout_all' });
  console.log('PASS new personal member setup from treasurer settings and deduplicated rosters');
  console.log('PASS replacement, unlink, stale session rejection and preserved profiles and PINs');
}

main().catch(err => {
  console.error('Treasurer smoke failed:', err instanceof assert.AssertionError ? err.message : err.name);
  process.exitCode = 1;
});

// Only for a disposable app/DB copy. Never look up a real member's origin.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const origins = 'settlement/origins';
const group = { action: 'verify_group', pin: GROUP_PIN };
const suffix = randomBytes(5).toString('hex');
const destination = '서울 중구 세종대로 110';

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
  const jar = new Map();
  async function call(path, body, status = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert(res.status === status, path + ' returned HTTP ' + res.status + ', expected ' + status);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0], name = pair.split('=')[0];
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, pair);
    }
    if (path === origins || path === 'schedule' || path === 'settlement')
      assert(/no-store/i.test(res.headers.get('cache-control')), path + ' can be cached');
    const data = await res.json();
    // This test uses the event list only, never the admin's directory of contacts.
    if (path === 'settlement' && res.ok) return { events: data.events };
    const publicEvents = new Set([
      data.event, ...(data.events ?? []), data.summary?.upcomingEvent,
      ...(data.summary?.recentTransactions ?? []).map(tx => tx.event),
    ]);
    const visible = JSON.stringify(data, function (key, value) {
      if (key === 'address' && publicEvents.has(this) && (value === null || typeof value === 'string'))
        return undefined;
      return value;
    });
    assert(!/"(?:credential|pinHash|contact|phone|address|realName|account|holder|vehicle)"\s*:/.test(visible),
      path + ' exposed private fields');
    if (!res.ok) assert(!('origins' in data), 'Denied response included origins');
    return data;
  }
  return { post: call, get: (path, status) => call(path, null, status) };
}

async function main() {
  const origin = localOrigin(), admin = client(origin), user = client(origin);
  await admin.post('auth', group);
  const manager = (await admin.get('bootstrap')).members.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer login');
  await admin.post('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert((await admin.get('auth')).isAdmin, 'Treasurer login failed');

  const name = 'blank-' + suffix;
  const { member } = await admin.post('settings', { action: 'add_member', name });
  assert(member?.id && member.name === name && member.role === 'MEMBER' && member.isActive,
    'Expected a new member with no saved address');
  const lookup = { memberIds: [member.id] };
  await user.get('recommend', 403);
  await user.post(origins, lookup, 403);
  await user.get('schedule', 403);
  await user.post('auth', group);
  await user.get('recommend', 403);
  await user.post(origins, lookup, 403);
  let pin;
  do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
  await user.post('profile', {
    action: 'register', nickname: 'trip-' + suffix, realName: 'Test ' + suffix, pin,
    address: '', region: '대구', phone: '', bank: '', holder: '', account: '', vehicle: '',
  });
  assert(!(await user.get('auth')).isAdmin, 'Expected regular member access');
  await user.post(origins, lookup, 403);
  await user.get('settlement', 403);
  await user.get('settlement?view=schedule', 403);
  await user.get('settlement/prices', 403);
  await user.post('settlement/road', {}, 403);
  const recs = await user.get('recommend');
  assert.equal(recs.myRegion, '대구');
  assert(Object.keys(recs).every(key => ['events', 'myRegion', 'ranked'].includes(key)));
  assert(recs.events.every(e => Object.keys(e).every(key => ['id', 'startAt', 'title', 'location', 'address'].includes(key))));
  assert(!recs.ranked || recs.ranked.every(c => c.city && c.spot && Object.keys(c).length === 2),
    'Other members’ location details were included in recommendations');
  console.log('PASS member-only recommendations without settlements or other members’ origins');
  const result = await admin.post(origins, lookup);
  assert(Array.isArray(result.origins) && result.origins.length === 0, 'Blank address produced an origin');
  console.log('PASS origins require treasurer access and skip a new member with no address');

  const fields = {
    action: 'create_event', title: 'Public destination ' + suffix,
    location: '서울시청', startAt: new Date(Date.now() + 86400000).toISOString(),
  };
  await user.post('schedule', { ...fields, address: 'https://example.org/map' }, 400);
  await user.post('schedule', { ...fields, address: 'x'.repeat(251) }, 400);
  const { event } = await user.post('schedule', { ...fields, address: '  ' + destination + '  ' });
  const { event: legacy } = await user.post('schedule', {
    ...fields, title: 'No address ' + suffix, location: 'https://example.org/map',
  });
  assert(event.id && legacy.id && event.id !== legacy.id, 'Expected two separate events');
  assert(event.address === destination && legacy.address === null, 'Incorrect address on creation');
  for (const { events } of [await user.get('schedule'), await admin.get('settlement')]) {
    const current = events.find(e => e.id === event.id), previous = events.find(e => e.id === legacy.id);
    assert(current?.address === destination && current.location === fields.location,
      'Destination address did not persist separately from the place name');
    assert(previous?.address === null && previous.location === legacy.location,
      'Legacy event without a street address was not preserved');
  }
  const next = (await user.get('bootstrap')).summary?.upcomingEvent;
  if (next?.id === event.id) assert(next.address === destination, 'Dashboard destination mismatch');
  await admin.post('auth', { action: 'logout' });
  await admin.post(origins, lookup, 403);
  for (const session of [admin, user]) await session.post('auth', { action: 'logout_all' });
  console.log('PASS public destination validation, schedule and settlement consistency, address-free events');
}

main().catch(error => {
  console.error('Travel address smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

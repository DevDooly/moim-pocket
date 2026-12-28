// Run against a disposable loopback copy only. Use no key or a fresh, synthetic
// cache with a dummy key. No valid credential or member address is submitted.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, TOUR_FIXTURE, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const recommendations = 'recommend?tour=1', catalog = 'recommend/tour', setup = catalog + '/key';
const suffix = randomBytes(5).toString('hex');
const absent = { place: 'fixture-' + suffix };
const invalid = { key: 'invalid' };

function localOrigin() {
  assert(TEST_COPY === 'yes' && GROUP_PIN && ADMIN_PIN && /^\d{1,5}$/.test(PORT), 'Requires a configured test copy');
  assert(['ready', 'unconfigured'].includes(TOUR_FIXTURE), 'Set TOUR_FIXTURE to ready or unconfigured');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

const only = (data, fields) => data && Object.keys(data).every(key => fields.includes(key));
const label = place => place.city + ' ' + place.spot;

function client(origin) {
  const jar = new Map();
  return async (path, body, expected = 200) => {
    const method = body ? 'POST' : 'GET';
    const response = await fetch(origin + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    const name = method + ' ' + path;
    assert([].concat(expected).includes(response.status), name + ' returned HTTP ' + response.status);
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      jar.set(pair.split('=')[0], pair);
    }
    const raw = await response.text();
    const data = JSON.parse(raw);
    if (path.startsWith('recommend')) {
      assert(/no-store/i.test(response.headers.get('cache-control')), name + ' should not be cached');
      assert(!/"(?:key|serviceKey|token|pinHash|contact|realName|phone|account|vehicle|memberId|origins|average|max|score)"\s*:/i.test(raw)
        && !raw.includes('private-' + suffix) && !raw.includes('apis.data.go.kr'),
      name + ' exposed private data');
      if (!response.ok) assert(only(data, ['error']) && data.error, name + ' returned data on denial');
    }
    return data;
  };
}

async function denied(call) {
  await call(recommendations, null, 403);
  await call('recommend?shuffle=1', null, 403);
  await call(catalog, null, 403);
  await call(catalog, absent, 403);
  await call(setup, invalid, 403);
}

async function register(call, region) {
  let pin;
  do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
  const result = await call('profile', {
    action: 'register', nickname: 'tour-' + region + '-' + suffix, realName: 'private-' + suffix,
    pin, region, address: '', phone: '', bank: '', holder: '', account: '', vehicle: '',
  });
  assert(result.memberId && !result.isAdmin, 'Expected an ordinary member');
}

async function verify(call) {
  const rec = await call(recommendations);
  assert(only(rec, ['events', 'myRegion', 'ranked', 'tour']) && typeof rec.myRegion === 'string'
    && rec.events.every(event => only(event, ['id', 'startAt', 'title', 'location', 'address'])),
  'Unexpected recommendation data');
  assert(rec.ranked?.length === 6 && rec.ranked.every(p => p.city && p.spot && only(p, ['city', 'spot'])),
    'Expected six group suggestions without individual measurements');
  const tour = await call(catalog);
  assert(tour.status === TOUR_FIXTURE && only(tour, ['status', 'loaded', 'total', 'updatedAt', 'places'])
    && JSON.stringify(tour) === JSON.stringify(rec.tour), 'Unexpected catalog state or payload');
  assert(Array.isArray(tour.places) && tour.total === tour.places.length && tour.loaded === tour.total,
    'Partial catalog returned');
  const unknown = await call(catalog, absent);
  assert(only(unknown, ['place']) && unknown.place === null, 'Unknown place should not resolve');
  await call(catalog, { place: ' ' }, 400);
  await call(catalog, { place: 'x'.repeat(251) }, 400);
  if (TOUR_FIXTURE === 'ready') {
    assert(tour.updatedAt > 0 && tour.total >= 12 && tour.places.every(p =>
      only(p, ['id', 'city', 'spot', 'address', 'lat', 'lng', 'theme']) && /^[가-힣 ·]+$/.test(p.theme) && p.id && p.spot && p.city && p.address
      && Number.isFinite(p.lat) && Number.isFinite(p.lng)), 'Invalid recommendation or non-display theme');
    const byLabel = new Map(tour.places.map(p => [label(p), p]));
    assert(byLabel.size === tour.total && rec.ranked.every(p => byLabel.has(label(p))),
      'Expected unique, catalog-based suggestions');
    const shuffled = await call('recommend?shuffle=1');
    assert(only(shuffled, ['ranked']) && shuffled.ranked.length === 6
      && shuffled.ranked.every(p => only(p, ['city', 'spot']) && byLabel.has(label(p))));
    for (const list of [rec.ranked, shuffled.ranked]) {
      assert.equal(new Set(list.map(p => p.city)).size, 6, 'Repeated district in group results');
    }
    const pick = label(rec.ranked[0]);
    const match = await call(catalog, { place: '  ' + pick.replace(/ /g, '  ') + '  ' });
    assert(only(match, ['place']) && JSON.stringify(match.place) === JSON.stringify(byLabel.get(pick)),
      'Travel poll name did not resolve to the public attraction');
  } else {
    assert(tour.updatedAt === null && tour.total === 0, 'Unconfigured catalog returned data');
    assert((await call(catalog, { place: label(rec.ranked[0]) })).place === null,
      'A default attraction was presented as a TourAPI result');
  }
  return rec;
}

async function main() {
  const origin = localOrigin(), user = client(origin), other = client(origin), admin = client(origin);
  const group = { action: 'verify_group', pin: GROUP_PIN };
  await denied(user);
  await user('auth', group);
  await denied(user);
  await register(user, '대구');
  await other('auth', group);
  await register(other, '전주');
  await user(setup, invalid, 403);
  const rec = await verify(user);
  assert(rec.myRegion === '대구', 'Expected only my own departure region');
  assert(!('tour' in await user('recommend')), 'Legacy request unexpectedly included the catalog');

  await admin('auth', group);
  const manager = (await admin('bootstrap')).members.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  const login = await admin('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert(login.isAdmin, 'Expected treasurer access');
  await admin(setup, invalid, TOUR_FIXTURE === 'ready' ? [400, 409] : 400);
  await verify(admin);
  for (const call of [user, other, admin]) await call('auth', { action: 'logout_all' });
  await denied(admin);
  console.log('PASS TourAPI ' + TOUR_FIXTURE + ' access, privacy, group ranking and label resolution');
}

main().catch(error => {
  console.error('Tour smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

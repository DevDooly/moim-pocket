// Run only on a disposable server with isolated database AND upload directory.
// All mutations target a newly created test event and synthetic participants.
// Road distances are fixtures. No map requests or actual transfers are made.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const suffix = randomBytes(5).toString('hex');
const group = { action: 'verify_group', pin: GROUP_PIN };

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
  async function call(method, path, body, expected = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    const label = method + ' ' + path.split('?')[0] + ' ' + (body?.action ?? '');
    assert(res.status === expected, label + ' returned HTTP ' + res.status + ', expected ' + expected);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0], name = pair.split('=')[0];
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, pair);
    }
    const data = await res.json();
    if (path === 'schedule' || path === 'settlement')
      assert(/no-store/i.test(res.headers.get('cache-control')), label + ' could be cached');
    if (path === 'schedule' || !res.ok)
      assert(!/"(?:credential|pinHash|contact|phone|realName|account|holder|vehicle|hipassRegistered|profileHipass|settlement|originTag)"\s*:/.test(JSON.stringify(data)),
        label + ' exposed private fields');
    return data;
  }
  return {
    get: (path, status) => call('GET', path, null, status),
    post: (path, body, status) => call('POST', path, body, status),
    delete: (path, status) => call('DELETE', path, null, status),
  };
}

async function register(session, label) {
  await session.post('auth', group);
  let pin;
  do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
  const result = await session.post('profile', {
    action: 'register', nickname: label + '-' + suffix, realName: 'QA ' + label, pin,
    address: 'QA origin ' + label, region: '', phone: '', bank: '', holder: '', account: '', vehicle: '',
  });
  assert(result.memberId && !result.isAdmin, 'Expected regular member');
  return result.memberId;
}

async function main() {
  const origin = localOrigin(), admin = client(origin), user = client(origin), other = client(origin);
  await admin.post('auth', group);
  const roster = (await admin.get('bootstrap')).members;
  const manager = roster.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  await admin.post('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert((await admin.get('auth')).isAdmin, 'Treasurer login failed');
  const driver = await register(user, 'auto'), manual = await register(other, 'manual');
  assert(driver !== manual && !roster.some(m => [driver, manual].includes(m.id)), 'Expected fresh test accounts');
  const before = new Set((await admin.get('schedule')).events.map(e => e.id));
  const initial = {
    title: 'QA schedule ' + suffix, location: '서울시청', address: '서울 중구 세종대로 110',
    startAt: new Date(Date.now() + 86400000).toISOString(), endAt: null, description: 'First',
  };
  const { event } = await user.post('schedule', { action: 'create_event', ...initial });
  assert(event?.id && !before.has(event.id) && event.title === initial.title,
    'Refusing to target a pre-existing or unrecognized event');
  const eventId = event.id;
  const find = result => result.events.find(e => e.id === eventId);
  const schedule = async () => find(await admin.get('schedule'));
  const settlement = async () => find(await admin.get('settlement'))?.settlement;
  const update = (session, revision, fields, status) => session.post('schedule',
    { ...fields, action: 'update_event', id: eventId, revision }, status);
  const remove = (session, revision, status) => session.delete('schedule?' +
    new URLSearchParams({ id: eventId, revision }), status);
  const change = (action, version, fields, status) => admin.post('settlement',
    { action, eventId, version, ...fields }, status).then(r => r.settlement);

  await user.post('schedule', { action: 'rsvp', eventId, memberId: driver, status: 'ATTEND' });
  const { transaction } = await admin.post('ledger', {
    action: 'create_transaction', eventId, memberId: driver, type: 'EXPENSE', amount: 7123,
    description: 'QA receipt ' + suffix,
  });
  const { album } = await user.post('gallery', { action: 'create_album', eventId, title: 'QA-' + suffix });
  assert(album?.id && album.eventId === eventId && album.title === 'QA-' + suffix, 'Expected linked test album');
  const photo = '/api/uploads/' + album.title + '/test.jpg';
  await user.post('gallery', { action: 'add_photos', albumId: album.id, uploaderId: driver, urls: [photo] });
  const original = await schedule();
  assert(original?.revision && !original.isSettled && original.rsvps.some(r => r.memberId === driver)
    && original.transactions.some(t => t.id === transaction.id) && original.albums.some(a => a.id === album.id),
  'Missing event revision, RSVP or ledger/album link');
  const visible = find(await user.get('schedule'));
  assert(visible?.address === initial.address && !visible.transactions?.length &&
    ['revision', 'isSettled', 'settlementLocked', 'hasPayments'].every(key => !(key in visible)),
  'Regular member received management fields or lost public address');
  const edited = {
    title: 'Updated ' + suffix, location: '경복궁', address: '서울 종로구 사직로 161',
    description: 'Updated details', startAt: new Date(Date.now() + 172800000).toISOString(),
    endAt: new Date(Date.now() + 259200000).toISOString(),
  };
  await user.get('settlement', 403);
  await update(user, original.revision, edited, 403);
  await remove(user, original.revision, 403);
  await update(admin, original.revision, { ...edited, address: 'https://example.org/map' }, 400);
  await update(admin, original.revision, { ...edited, endAt: initial.startAt }, 400);
  await update(admin, original.revision, edited);
  const current = await schedule();
  assert(current.revision !== original.revision && Object.keys(edited).every(k => current[k] === edited[k])
    && current.rsvps.some(r => r.memberId === driver), 'Event fields or RSVP mismatch after edit');
  await update(admin, original.revision, initial, 409);
  await remove(admin, original.revision, 409);
  console.log('PASS member access, treasurer edits, date/address validation and stale event protection');

  const directory = await admin.get('settlement');
  assert(find(directory)?.address === edited.address && !find(directory).settlement, 'Missing public destination');
  const { tollPlan, summarize } = await import('../src/lib/trip.ts');
  assert.equal(find(directory).endAt, edited.endAt);
  assert.equal(find(await admin.get('settlement?view=schedule')).endAt, edited.endAt);
  function trip(destination) {
    const riders = [driver, manual].map(memberId => {
      const originTag = directory.people.find(p => p.id === memberId)?.originTag;
      assert(originTag, 'Missing test origin tag');
      return {
        memberId, mode: '자차', model: 'QA', fuel: '보통휘발유', efficiency: 12, tier: 2, rate: 1600,
        km: memberId === driver ? 45 : 57, manualKm: memberId === manual,
        source: 'QA', note: '', waypoints: ['QA stop'],
        road: { originTag, outboundMeters: 20000, returnMeters: 25000,
          outboundToll: 1200, returnToll: 1500, calculatedAt: new Date().toISOString() },
        ...(memberId === manual && { tollOverride: 0 }),
      };
    });
    return {
      destination, riders, mode: 'fund', locked: true, paid: [],
      costs: [{ memberId: driver, label: 'QA meal', checked: true, amount: 5123 }],
    };
  }
  function assertRecalculation(data) {
    assert(!data.locked && !data.paidDestination && !data.paid.length &&
      data.riders.every(r => !r.road && r.waypoints[0] === 'QA stop') &&
      data.riders[0].km === 0 && data.riders[1].km === 57 && data.riders[1].manualKm &&
      data.riders[0].tollOverride === undefined && data.riders[1].tollOverride === 0 &&
      data.costs[0].amount === 5123 && data.costs[0].checked,
    'Expected cleared map estimates, retained manual distance and tolls, waypoints and personal expenses');
  }
  await change('save', 0, { expectedDestination: initial.address, trip: trip(initial.address) }, 409);
  const invalid = trip(edited.address);
  invalid.riders[0].tollOverride = -50;
  await change('save', 0, { expectedDestination: edited.address, trip: invalid }, 400);
  const electric = trip(edited.address);
  Object.assign(electric.riders[0], { fuel: '전기', model: 'QA EV', profileHipass: false });
  Object.assign(electric.riders[0].road, { tollClass: 'eco', outboundExpressway: 800, returnExpressway: 1500 });
  electric.tollPlan = tollPlan(edited);
  const wrongRate = structuredClone(electric);
  wrongRate.tollPlan.returning.percent = 9;
  await change('save', 0, { trip: wrongRate }, 409);
  const wrongClass = structuredClone(electric);
  wrongClass.riders[0].model = '기아 레이 EV';
  await change('save', 0, { trip: wrongClass }, 409);
  const originalContact = directory.people.find(p => p.id === driver).contact;
  assert.equal(originalContact.hipassRegistered, false);
  const { contact } = await admin.post('settlement', {
    action: 'contact', contact: { ...originalContact, vehicle: 'QA EV', hipassRegistered: true },
  });
  assert.equal(contact.hipassRegistered, true);
  assert.equal((await admin.get('settlement?view=schedule')).contactVersions[driver], contact.version);
  await change('save', 0, { trip: electric }, 409);
  electric.riders[0].profileHipass = true;
  const locked = await change('save', 0, { expectedDestination: edited.address, trip: electric });
  assert.equal(locked.data.riders[0].profileHipass, true);
  await admin.post('settlement', { action: 'contact', contact: { ...contact, hipassRegistered: false } });
  assert.deepEqual(await settlement(), locked, 'A profile edit changed a locked payment');
  assert.deepEqual(locked.data.tollPlan, electric.tollPlan);
  assert.deepEqual(summarize((await settlement()).data), summarize(electric));
  console.log('PASS EV toll basis, class mismatch, stale discounts and locked settlement totals');
  assert.equal(locked.data.riders[1].tollOverride, 0);
  assert.equal(locked.data.riders[0].road.outboundToll, 1200);
  assert.equal(locked.data.riders[0].road.returnToll, 1500);
  await remove(admin, current.revision, 409);
  const confirmed = await schedule();
  assert(confirmed.isSettled && confirmed.settlementLocked && !confirmed.hasPayments, 'Expected an unpaid lock');
  await update(admin, confirmed.revision, { ...edited, description: 'Metadata only' });
  assert.deepEqual(await settlement(), locked, 'Metadata-only changes altered settlement');
  const moved = { ...edited, address: '서울 종로구 율곡로 99', location: '창덕궁' };
  await update(admin, (await schedule()).revision, moved);
  const unlocked = await settlement();
  assert(unlocked.version === locked.version + 1 && unlocked.data.destination === moved.address,
    'Address not synchronized to saved settlement');
  assertRecalculation(unlocked.data);
  await change('save', locked.version, { trip: locked.data }, 409);
  console.log('PASS stale settlement checks, destination sync, unpaid unlock and manual mileage preservation');

  const restored = await change('save', unlocked.version, { trip: trip(moved.address) });
  const payment = { key: '>' + driver, paid: true };
  const paid = await change('payment', restored.version, payment);
  const recorded = await schedule();
  assert(recorded.settlementLocked && recorded.hasPayments, 'Missing paid flag');
  await update(admin, recorded.revision, { ...moved, address: null });
  const relocated = await settlement();
  assert.deepEqual(relocated.data, { ...paid.data, destination: moved.location, paidDestination: moved.address },
    'Paid settlement lost its original calculation basis or payment history');
  await change('reopen', relocated.version, {}, 409);
  const cleared = await change('payment', relocated.version, { ...payment, paid: false });
  const reopened = await change('reopen', cleared.version, {});
  assertRecalculation(reopened.data);
  const finalRow = await schedule();
  await update(admin, finalRow.revision, { ...moved, address: null, location: '서울역' });
  const draft = await settlement();
  assert(draft.data.destination === '서울역' && draft.version === reopened.version + 1, 'Place-only edit missed');
  const finalLock = await change('save', draft.version, { trip: trip('서울역') });
  const stale = await schedule();
  await change('payment', finalLock.version, payment);
  await remove(admin, stale.revision, 409);
  console.log('PASS paid basis preserved, reopening after unmarking, location fallback, payment race');

  const latest = await schedule();
  await remove(admin, latest.revision);
  await remove(admin, latest.revision, 409);
  assert(!(await schedule()) && !find(await admin.get('settlement')), 'Deleted event still listed');
  await change('save', 0, { trip: trip('서울역') }, 409);
  const receipt = (await admin.get('ledger')).transactions.find(t => t.id === transaction.id);
  assert(receipt?.amount === transaction.amount && receipt.description === transaction.description &&
    receipt.memberId === driver && receipt.eventId === null, 'Linked ledger transaction lost or changed');
  const retained = (await admin.get('gallery')).albums.find(a => a.id === album.id);
  assert(retained?.title === album.title && retained.eventId === null &&
    retained.photos.some(p => p.url === photo && p.uploaderId === driver), 'Album or photo reference lost');
  for (const session of [admin, user, other]) await session.post('auth', { action: 'logout_member' });
  console.log('PASS paid event deleted, ledger, album and photo preserved without event links');
}

main().catch(error => {
  console.error('Schedule edit smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

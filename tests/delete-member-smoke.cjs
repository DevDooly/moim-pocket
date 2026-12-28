// Disposable local DB only. All member mutations target accounts created by this run.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const rejected = [400, 403, 404, 409];
const suffix = randomBytes(5).toString('hex');
const group = { action: 'verify_group', pin: GROUP_PIN };
const deletedName = '삭제된 회원';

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
  async function call(path, body, expected = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    const label = path.split('?')[0] + ' ' + (body?.action || 'GET');
    assert([].concat(expected).includes(res.status), label + ' returned HTTP ' + res.status);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0], name = pair.split('=')[0];
      if (pair.endsWith('=') || /;\s*Max-Age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, pair);
    }
    const raw = await res.text();
    assert(!/"(?:pin|credential|pinHash|temporaryPin|temporaryUntil)"\s*:/.test(raw),
      label + ' exposed credentials');
    if (!res.ok || body?.action === 'delete_member')
      assert(!/"(?:realName|phone|address|account|contact|vehicle)"\s*:/.test(raw),
        label + ' exposed private fields');
    return JSON.parse(raw);
  }
  return {
    get: (path, status) => call(path, null, status),
    post: call,
    login: id => call('profile', { action: 'login', memberId: id, pin: ADMIN_PIN }),
  };
}

async function main() {
  const origin = localOrigin(), admin = client(origin), secondary = client(origin);
  await admin.post('auth', group);
  const roster = (await admin.get('bootstrap')).members;
  const manager = roster.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  await admin.login(manager.id);
  assert((await admin.get('auth')).isAdmin, 'Treasurer login failed');
  const reserved = new Set(roster.map(m => m.id));
  const created = new Set();
  async function add(name, role = 'MEMBER') {
    const { member } = await admin.post('settings', { action: 'add_member', name, role });
    assert(member?.id && !reserved.has(member.id) && !created.has(member.id) &&
      member.name === name && member.isActive && member.role === role, 'Expected a fresh QA account');
    created.add(member.id);
    return member;
  }
  function deletion(member) {
    assert(created.has(member.id), 'Refusing to target a pre-existing account');
    return { action: 'delete_member', id: member.id, expectedName: member.name };
  }
  const setActive = (member, isActive, status) =>
    admin.post('settings', { action: 'update_member', id: member.id, isActive }, status);
  async function removeDormant(member) {
    const row = (await admin.get('settings')).members.find(m => m.id === member.id);
    assert(row?.isActive === false && row.name === member.name, 'Expected a dormant QA account');
    await admin.post('settings', { ...deletion(member), expectedName: 'stale-' + suffix }, rejected);
    await admin.post('settings', deletion(member));
    await admin.post('settings', deletion(member), rejected);
    await admin.get('settings/member?id=' + encodeURIComponent(member.id), rejected);
    await setActive(member, true, rejected);
    assert(!(await admin.get('settings')).members.some(m => m.id === member.id),
      'Deleted member still listed or restored');
  }

  const person = await add('plain-' + suffix);
  const spare = await add('admin-' + suffix, 'ADMIN');
  await secondary.post('settings', deletion(person), 403);
  await secondary.post('auth', group);
  await secondary.post('settings', deletion(person), 403);
  await secondary.login(spare.id);
  await secondary.post('settings', deletion(spare), rejected);
  await admin.post('settings', deletion(person), rejected);
  await secondary.post('settings', { action: 'link_treasurer', memberId: person.id });
  assert((await secondary.get('auth')).memberId === person.id, 'Test link not applied');
  for (const target of [spare, person]) {
    await admin.post('settings', deletion(target), rejected);
    await secondary.post('settings', deletion(target), rejected);
  }
  const other = await add('linked-' + suffix);
  await secondary.post('settings', { action: 'update_member', id: other.id, isActive: false });
  await secondary.post('settings', deletion(other));
  assert(!(await admin.get('settings')).members.some(m => m.id === other.id),
    'A linked treasurer could not delete a dormant member');
  await secondary.post('settings', { action: 'unlink_treasurer' });
  await setActive(person, false);
  await secondary.post('auth', { action: 'logout' });
  assert(!(await secondary.get('auth')).isAdmin, 'Could not leave treasurer mode');
  await secondary.post('settings', deletion(person), 403);
  await secondary.post('auth', { action: 'logout_all' });
  await removeDormant(person);
  await setActive(spare, false);
  await removeDormant(spare);
  console.log('PASS access checks, linked treasurer deletion, active and linked protections, dormant member and admin deletion');

  // Separate reference types catch deletions that check only relational foreign keys.
  const payer = await add('payer-' + suffix), rider = await add('rider-' + suffix);
  const privateMarker = 'private-' + suffix;
  for (const member of [payer, rider]) {
    await admin.post('settings/member', {
      memberId: member.id, version: 0, nickname: member.name, expectedNickname: member.name,
      realName: privateMarker, address: '', region: '', phone: '010-0000-0000',
      bank: '', account: '', holder: '', vehicle: '',
    });
  }
  const year = new Date().getFullYear(), month = 5;
  await admin.post('ledger', { action: 'bulk_dues', memberIds: [payer.id], year, month, amount: 12345 });
  const memo = 'QA memo ' + suffix;
  const { transaction } = await admin.post('ledger', {
    action: 'create_transaction', type: 'EXPENSE', amount: 321, memberId: payer.id, description: memo,
  });
  const { event } = await admin.post('schedule', {
    action: 'create_event', title: 'QA trip ' + suffix, startAt: new Date().toISOString(),
  });
  const { settlement } = await admin.post('settlement', {
    action: 'save', eventId: event.id, version: 0,
    trip: {
      destination: 'QA', mode: 'fund', locked: true, paid: [],
      riders: [{ memberId: rider.id, mode: '버스', model: '', fuel: '보통휘발유',
        km: 0, efficiency: 0, tier: 2, rate: 0, source: '', note: '' }],
      costs: [{ memberId: rider.id, amount: 4321, label: 'QA', checked: true }],
    },
  });
  for (const member of [payer, rider]) {
    await setActive(member, false);
    await removeDormant(member);
    await admin.post('settlement', { action: 'contact', contact: {
      memberId: member.id, version: 0, realName: privateMarker, address: '', region: '',
      phone: '', bank: '', account: '', holder: '', vehicle: '',
    } }, 409);
  }
  const ledger = await admin.get('ledger?year=' + year);
  const history = ledger.transactions.find(tx => tx.id === transaction.id);
  assert(history?.amount === 321 && history.description === memo && history.member?.name === deletedName,
    'Deleted payer lost the transaction, manual memo or anonymous label');
  const dues = ledger.duesRecords.find(d => d.memberId === payer.id && d.month === month);
  const receipt = ledger.transactions.find(tx => tx.memberId === payer.id && tx.category === '회비');
  assert(dues?.amount === 12345 && dues.member?.name === deletedName &&
    receipt?.amount === 12345 && receipt.member?.name === deletedName &&
    receipt.description.includes(deletedName) && !receipt.description.includes(payer.name),
  'Dues record missing or generated receipt retained the nickname');
  const saved = await admin.get('settlement');
  const archived = saved.people.find(m => m.id === rider.id);
  assert(archived?.deleted === true && !archived.isActive && archived.name === deletedName && archived.contact === null,
    'Historical rider did not become an anonymous inactive reference');
  const retained = saved.events.find(e => e.id === event.id)?.settlement;
  assert(retained?.version === settlement.version && retained.data.locked &&
    retained.data.riders[0].memberId === rider.id && retained.data.costs[0].amount === 4321,
  'Saved trip or historical cost changed during deletion');
  assert(!JSON.stringify([ledger, saved]).includes(privateMarker), 'A deleted contact remained visible');
  for (const list of [ledger.members, (await admin.get('bootstrap')).members, (await admin.get('settings')).members])
    assert(!list.some(m => created.has(m.id)), 'Deleted account remained in a public roster');
  for (const member of [person, spare, payer, rider]) await add(member.name);
  await admin.post('auth', { action: 'logout_all' });
  console.log('PASS lookup and reactivation blocked, anonymous ledger and trip history, nickname reuse');
}

main().catch(error => {
  console.error('Delete member smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

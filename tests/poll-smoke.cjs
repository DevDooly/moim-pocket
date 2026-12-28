// Synthetic members and polls on a disposable database only.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const suffix = randomBytes(5).toString('hex');
const created = new Set();

function origin() {
  assert(TEST_COPY === 'yes' && GROUP_PIN && ADMIN_PIN, 'Requires a configured test copy');
  assert(/^\d{1,5}$/.test(PORT), 'Invalid port');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

function client(base) {
  const jar = new Map();
  async function call(path, body, status = 200, method = body ? 'POST' : 'GET') {
    const res = await fetch(base + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    const label = path.split('?')[0] + ' ' + (body?.action || method);
    assert(res.status === status, label + ' returned ' + res.status + ', expected ' + status);
    for (const item of res.headers.getSetCookie()) {
      const pair = item.split(';')[0];
      jar.set(pair.split('=')[0], pair);
    }
    const raw = await res.text();
    if (path.startsWith('polls')) {
      assert(/no-store/.test(res.headers.get('cache-control')), 'Poll response must be private');
      assert(!/"(?:contact|realName|address|credential|pinHash|phone|account|vehicle)"\s*:/.test(raw),
        'A private profile field was returned with the poll');
    }
    return JSON.parse(raw);
  }
  return {
    call,
    async remove(id, status = 200) {
      assert(created.has(id), 'Refusing to delete an existing poll');
      return call('polls?id=' + encodeURIComponent(id), null, status, 'DELETE');
    },
  };
}

async function test() {
  const base = origin(), admin = client(base), member = client(base), guest = client(base);
  const enter = { action: 'verify_group', pin: GROUP_PIN };
  await admin.call('auth', enter);
  const manager = (await admin.call('bootstrap')).members.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  await admin.call('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert((await admin.call('auth')).isAdmin, 'Treasurer login failed');
  const prior = new Set((await admin.call('polls')).polls.map(p => p.id));
  const input = {
    action: 'create_poll', title: 'QA 여행지 ' + suffix,
    options: ['가평 자라섬', '춘천 의암호', '단양 도담삼봉'], allowMultiple: true, allowAddOption: true,
  };
  await member.call('polls', input, 403);
  await member.call('auth', enter);
  await member.call('polls', input, 403);
  let pin;
  do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
  await member.call('profile', {
    action: 'register', nickname: 'poll-' + suffix, realName: 'QA ' + suffix, pin,
    address: '', region: '', phone: '', bank: '', holder: '', account: '', vehicle: '',
  });
  const { memberId, isAdmin } = await member.call('auth');
  assert(memberId && !isAdmin, 'Expected ordinary member session');
  await member.call('polls', { ...input, options: ['여행', '  여행 '] }, 400);
  await member.call('polls', { ...input, options: ['여행'] }, 400);

  const find = async id => (await member.call('polls')).polls.find(p => p.id === id);
  async function make(fields) {
    const { poll } = await member.call('polls', fields);
    assert(poll?.id && !prior.has(poll.id) && !created.has(poll.id) && poll.title === fields.title,
      'Created poll did not match the request');
    created.add(poll.id);
    return find(poll.id);
  }

  const first = await make(input);
  assert(first && first.allowMultiple && first.allowAddOption && !first.isClosed);
  assert.deepEqual(first.options.map(o => o.text).sort(), [...input.options].sort());
  const second = await make({ ...input, title: 'QA 단일 ' + suffix, allowMultiple: false, allowAddOption: false });
  const vote = { action: 'vote', pollId: first.id, memberId, optionIds: first.options.slice(0, 2).map(o => o.id) };
  await member.call('polls', vote);
  await member.call('polls', { ...vote, optionIds: [second.options[0].id] }, 400);
  const retained = await find(first.id);
  assert(retained.options.filter(o => o.votes.some(v => v.memberId === memberId)).length === 2,
    'An invalid selection cleared valid votes');
  const add = { action: 'add_option', pollId: first.id, text: '포항 영일대' };
  await member.call('polls', add);
  await member.call('polls', add, 400);
  await member.call('polls', { ...add, pollId: second.id }, 400);
  console.log('PASS ordinary member travel polls, duplicate choices, voting and independent member data');

  const close = { action: 'close_poll', pollId: first.id };
  await guest.remove(first.id, 403);
  await guest.call('auth', enter);
  await guest.remove(first.id, 403);
  await member.call('polls', close, 403);
  await member.remove(first.id, 403);
  await admin.call('auth', { action: 'logout' });
  await admin.remove(first.id, 403);
  await admin.call('auth', { action: 'verify_admin', pin: ADMIN_PIN });
  await admin.call('polls', close);
  assert((await find(first.id))?.isClosed);
  await member.call('polls', vote, 400);
  await member.remove(first.id, 403);
  await admin.remove(first.id);
  await admin.remove(first.id, 404);
  await member.call('polls', vote, 404);
  await member.call('polls', add, 404);
  assert(!(await find(first.id)) && (await find(second.id))?.isClosed === false);
  await admin.remove(second.id);
  assert(!(await find(second.id)));
  const dashboard = (await member.call('bootstrap')).summary.activePolls;
  assert(dashboard.every(p => !created.has(p.id)), 'Deleted poll still shown on dashboard');
  for (const session of [member, admin]) await session.call('auth', { action: 'logout_member' });
  console.log('PASS treasurer-only deletion of open and closed polls, stale requests and dashboard cleanup');
}

test().catch(error => {
  console.error('Poll smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

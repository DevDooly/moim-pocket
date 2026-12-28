// Disposable local DB only. Only polls and schedules created by this run are changed.
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { TEST_COPY, GROUP_PIN, ADMIN_PIN, PORT = '3000', BASE_URL } = process.env;
const suffix = randomBytes(5).toString('hex');
const rejected = [400, 404, 409];

function localOrigin() {
  assert(TEST_COPY === 'yes' && GROUP_PIN && ADMIN_PIN, 'Requires a configured test copy');
  assert(/^\d{1,5}$/.test(PORT), 'Invalid port');
  const url = new URL(process.argv[2] || BASE_URL || 'http://127.0.0.1:' + PORT);
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Refusing non-loopback or non-root URL');
  return url.origin;
}

function client(origin) {
  const jar = new Map();
  return async (path, body, expected = 200, method = body ? 'POST' : 'GET') => {
    const res = await fetch(origin + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...jar.values()].join('; ') },
      body: body ? JSON.stringify(body) : undefined,
    });
    const label = path.split('?')[0] + ' ' + (body?.action || method);
    assert([].concat(expected).includes(res.status), label + ' returned ' + res.status + ', expected ' + expected);
    for (const item of res.headers.getSetCookie()) {
      const pair = item.split(';')[0];
      jar.set(pair.split('=')[0], pair);
    }
    const raw = await res.text();
    if (/^(polls|schedule)/.test(path)) {
      assert(/no-store/.test(res.headers.get('cache-control')), label + ' should not be cached');
      assert(!/"(?:credential|pinHash|contact|realName|phone|account|holder|vehicle|settlement)"\s*:/.test(raw),
        label + ' exposed private fields');
    }
    return JSON.parse(raw);
  };
}

async function main() {
  const origin = localOrigin(), admin = client(origin), member = client(origin), other = client(origin);
  const enter = { action: 'verify_group', pin: GROUP_PIN };
  await admin('auth', enter);
  const roster = (await admin('bootstrap')).members;
  const manager = roster.find(m => m.role === 'ADMIN' && m.isActive);
  assert(manager, 'Fixture needs an active treasurer');
  await admin('profile', { action: 'login', memberId: manager.id, pin: ADMIN_PIN });
  assert((await admin('auth')).isAdmin, 'Treasurer login failed');
  async function register(session, name) {
    await session('auth', enter);
    let pin;
    do pin = String(randomInt(100000, 1000000)); while ([GROUP_PIN, ADMIN_PIN].includes(pin));
    const { memberId, isAdmin } = await session('profile', {
      action: 'register', nickname: name + '-' + suffix, realName: 'QA ' + suffix, pin,
      address: '', region: '', phone: '', bank: '', account: '', holder: '', vehicle: '',
    });
    assert(memberId && !isAdmin && !roster.some(m => m.id === memberId), 'Expected fresh ordinary member');
    return memberId;
  }
  const memberId = await register(member, 'voter1'), otherId = await register(other, 'voter2');
  assert(memberId !== otherId);

  const priorPolls = new Set((await admin('polls')).polls.map(p => p.id));
  const priorEvents = new Set((await admin('schedule')).events.map(e => e.id));
  const polls = new Set(), events = new Set();
  const readPoll = async id => (await member('polls')).polls.find(p => p.id === id);
  const readEvent = async id => (await admin('schedule')).events.find(e => e.id === id);
  async function make(options, isTravel, expectedTravel = true) {
    const title = 'QA ' + suffix + ' ' + polls.size;
    const { poll } = await member('polls', { action: 'create_poll', title, isTravel, options, allowMultiple: true });
    assert(poll?.id && !priorPolls.has(poll.id) && !polls.has(poll.id) && poll.title === title,
      'Refusing to target a pre-existing or unrecognized poll');
    polls.add(poll.id);
    const current = await readPoll(poll.id);
    assert(current && current.isTravel === expectedTravel && !current.isClosed &&
      current.scheduledEventId === null, 'Unexpected poll kind or initial link');
    assert.deepEqual(current.winnerOptionIds, []);
    assert.deepEqual(current.options.map(o => o.text).sort(), [...options].sort());
    return { ...current, options: options.map(text => current.options.find(o => o.text === text)) };
  }
  async function vote(poll, ...indices) {
    assert(polls.has(poll.id));
    await member('polls', {
      action: 'vote', memberId, pollId: poll.id, optionIds: indices.map(i => poll.options[i].id),
    });
    assert.deepEqual((await readPoll(poll.id)).winnerOptionIds, [], 'An open poll already has winners');
  }
  async function close(poll, ...winners) {
    assert(polls.has(poll.id));
    await admin('polls', { action: 'close_poll', pollId: poll.id });
    const closed = await readPoll(poll.id);
    assert(closed?.isClosed && closed.scheduledEventId === null);
    assert.deepEqual([...closed.winnerOptionIds].sort(), winners.map(i => poll.options[i].id).sort());
  }
  async function deletePoll(poll) {
    assert(polls.has(poll.id), 'Refusing to delete an existing poll');
    await admin('polls?id=' + encodeURIComponent(poll.id), null, 200, 'DELETE');
    assert(!(await readPoll(poll.id)));
  }
  function request(poll, index, address) {
    assert(polls.has(poll.id));
    const option = poll.options[index];
    return {
      action: 'create_from_poll', pollId: poll.id, optionId: option.id, location: option.text,
      title: 'QA trip ' + suffix, description: 'QA travel vote', address,
      startAt: new Date(Date.now() + 86400000).toISOString(), endAt: new Date(Date.now() + 172800000).toISOString(),
    };
  }
  async function schedule(input) {
    assert(polls.has(input.pollId));
    const { ok, event } = await admin('schedule', input);
    assert(ok && event?.id && !priorEvents.has(event.id) && !events.has(event.id) && event.title === input.title,
      'Refusing to target a pre-existing or unrecognized schedule');
    events.add(event.id);
    assert((await readPoll(input.pollId)).scheduledEventId === event.id, 'Missing poll to schedule link');
    const saved = await readEvent(event.id);
    assert(saved && ['title', 'description', 'location', 'address', 'startAt', 'endAt'].every(k => saved[k] === input[k]),
      'Winning destination or schedule fields changed');
    const trip = (await admin('settlement')).events.find(e => e.id === event.id);
    assert(trip?.address === input.address && trip.location === input.location, 'Settlement destination mismatch');
    return event.id;
  }
  async function deleteEvent(id) {
    assert(events.has(id), 'Refusing to delete an existing event');
    const row = await readEvent(id);
    assert(row?.revision && row.title === 'QA trip ' + suffix, 'Expected a disposable event with a revision');
    await admin('schedule?' + new URLSearchParams({ id, revision: row.revision }), null, 200, 'DELETE');
    assert(!(await readEvent(id)));
  }

  const ordinary = await make(['비빔밥', '냉면'], undefined, false);
  await vote(ordinary, 0);
  await close(ordinary);
  await admin('schedule', request(ordinary, 0, '서울 중구 세종대로 110'), rejected);
  const regular = await make(['가평 자라섬', '춘천 의암호'], false, false);
  await vote(regular, 0);
  await close(regular);
  await admin('schedule', request(regular, 0, '경기 가평군 가평읍 달전리 30'), rejected);
  const empty = await make(['경복궁', '창덕궁'], true);
  await close(empty);
  await admin('schedule', request(empty, 0, '서울 종로구 사직로 161'), rejected);
  const travel = await make(['서울시청', '경복궁', '창덕궁'], true);
  await vote(travel, 0, 1);
  await other('polls', { action: 'vote', pollId: travel.id, memberId: otherId, optionIds: [travel.options[1].id] });
  const winner = request(travel, 1, '서울 종로구 사직로 161');
  await admin('schedule', winner, rejected);
  await close(travel, 1);
  await member('schedule', winner, 403);
  await admin('schedule', request(travel, 0, '서울 중구 세종대로 110'), rejected);
  await admin('schedule', request(travel, 2, '서울 종로구 율곡로 99'), rejected);
  await admin('schedule', { ...winner, optionId: empty.options[0].id }, rejected);
  await admin('schedule', { ...winner, location: travel.options[2].text }, rejected);
  assert((await readPoll(travel.id)).scheduledEventId === null);
  const first = await schedule(winner);
  await admin('schedule', winner, rejected);
  await deletePoll(travel);
  await admin('schedule', winner, rejected);
  const retained = (await member('schedule')).events.find(e => e.id === first);
  assert(retained?.address === winner.address && retained.location === winner.location,
    'Poll deletion changed its existing schedule');
  await deleteEvent(first);
  console.log('PASS treasurer-only winning trip, address sync, rejected non-winning or stale choices and retained schedule');

  // Earlier recommendation clients sent the catalogue names but no isTravel flag.
  const legacy = await make(['가평 자라섬', '춘천 의암호', '단양 도담삼봉']);
  await vote(legacy, 0, 1);
  await close(legacy, 0, 1);
  const one = request(legacy, 0, '경기 가평군 가평읍 달전리 30');
  const two = request(legacy, 1, '강원특별자치도 춘천시 칠전동 468-1');
  const tied = await schedule(two);
  await admin('schedule', one, rejected);
  assert((await readPoll(legacy.id)).scheduledEventId === tied, 'Duplicate changed the winning schedule');
  await deleteEvent(tied);
  assert((await readPoll(legacy.id)).scheduledEventId === null, 'Deleted event still linked');
  const replacement = await schedule(one);
  await deleteEvent(replacement);
  for (const poll of [ordinary, regular, empty, legacy]) await deletePoll(poll);
  assert((await admin('schedule')).events.every(e => priorEvents.has(e.id)),
    'An invalid or duplicate request left a new schedule behind');
  for (const session of [member, other, admin]) await session('auth', { action: 'logout_member' });
  console.log('PASS legacy recommendation detection, tie choice, one event per poll and re-registration after deletion');
}

main().catch(error => {
  console.error('Travel poll smoke failed:', error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
});

// Run against a freshly migrated local Wrangler preview only.
import assert from 'node:assert/strict';
import { districtKey } from '../../src/lib/places.ts';

const origin = new URL('http://127.0.0.1:8787');
if (process.argv[2]) {
  assert.match(process.argv[2], /^\d{1,5}$/);
  origin.port = process.argv[2];
}
const memberId = 'demo-member-a';

function client() {
  const jar = new Map();
  return async (path, body, expected = 200) => {
    const method = body === 'DELETE' ? 'DELETE' : body ? 'POST' : 'GET';
    const cookie = [...jar.values()].join('; ');
    const response = await fetch(origin.origin + '/api/' + path, {
      method, redirect: 'error', headers: { origin: origin.origin, cookie, 'content-type': 'application/json' },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${data?.error ?? ''}`);
    assert.ok(data, `${path} must return JSON`);
    for (const item of response.headers.getSetCookie()) {
      const [pair] = item.split(';');
      jar.set(pair.split('=')[0], pair);
    }
    return data;
  };
}

async function login(api, id, pin, isAdmin) {
  await api('auth', { action: 'verify_group', pin: '1234' });
  assert.ok((await api('bootstrap')).members.some(m => m.id === id));
  await api('profile', { action: 'login', memberId: id, pin });
  assert.deepEqual(await api('auth'), { isGroupVerified: true, memberId: id, isAdmin, canElevate: isAdmin });
}

const member = client();
const admin = client();
let pollId, eventId;
try {
  await login(member, memberId, '123456', false);
  await login(admin, 'demo-admin', '9999', true);
  await member('settlement', undefined, 403);
  const { tour, ranked } = await member('recommend?tour=1');
  assert.equal(tour.status, 'ready');
  assert.ok(tour.places.every(p => p.theme && p.address));
  const next = (await member('recommend?shuffle=1')).ranked;
  assert.ok(next.every(p => !ranked.some(old => old.city === p.city && old.spot === p.spot)));
  for (const draw of [ranked, next]) {
    assert.equal(draw.length, 6);
    assert.equal(new Set(draw.map(districtKey)).size, 6);
  }
  const options = ranked.slice(0, 2).map(p => p.city + ' ' + p.spot);
  const title = '데모 여행 테스트 ' + Date.now();
  const { poll } = await member('polls', { action: 'create_poll', title, isTravel: true, options });
  pollId = poll.id;
  const readPoll = async () => (await admin('polls')).polls.find(p => p.id === pollId);
  const { id: optionId, text: location } = (await readPoll()).options.find(o => o.text === options[0]);
  await member('polls', { action: 'vote', memberId, pollId, optionIds: [optionId] });
  await admin('polls', { action: 'close_poll', pollId });
  assert.deepEqual((await readPoll()).winnerOptionIds, [optionId]);
  const { place } = await admin('recommend/tour', { place: location });
  assert.ok(place?.address);
  const { event } = await admin('schedule', {
    action: 'create_from_poll', pollId, optionId, title, location, address: place.address,
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  eventId = event.id;
  assert.equal((await readPoll()).scheduledEventId, eventId);
  assert.equal((await admin('settlement')).events.find(e => e.id === eventId).address, place.address);
} finally {
  try {
    if (eventId) {
      const { revision } = (await admin('schedule')).events.find(e => e.id === eventId);
      await admin('schedule?' + new URLSearchParams({ id: eventId, revision }), 'DELETE');
    }
  } finally {
    if (pollId) await admin('polls?id=' + encodeURIComponent(pollId), 'DELETE');
    await Promise.all([member, admin].map(api => api('auth', { action: 'logout_all' })));
  }
}
console.log('PASS · 데모 로그인, 권한, 여행지 추천, 투표, 일정 등록, 정산 주소, 삭제');

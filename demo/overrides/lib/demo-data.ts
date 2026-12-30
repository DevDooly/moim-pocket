import { getDatabase } from './prisma';
import { demoVehicles } from './demo-vehicles';

/** Explicitly invoked by demo mode. These records contain synthetic data only. */
export async function ensureDemoData() {
  const database = getDatabase();
  const existingMember = await database.prepare('SELECT "id" FROM "Member" LIMIT 1').first();
  if (existingMember) {
    return;
  }

  const now = new Date();
  const createdAt = now.toISOString().replace('Z', '+00:00');
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const eventStart = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().replace('Z', '+00:00');
  const pollCloses = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString().replace('Z', '+00:00');
  const members = [
    { id: 'demo-admin', name: '체험 총무', role: 'ADMIN', address: '서울특별시 중구 세종대로 110' },
    { id: 'demo-member-a', name: '모임원 A', role: 'MEMBER', address: '경기도 수원시 팔달구 효원로 241' },
    { id: 'demo-member-b', name: '모임원 B', role: 'MEMBER', address: '인천광역시 남동구 정각로 29' },
    { id: 'demo-member-c', name: '모임원 C', role: 'MEMBER', address: '대전광역시 서구 둔산로 100' },
  ];
  const statements: D1PreparedStatement[] = [
    database.prepare(
      'INSERT OR IGNORE INTO "GroupSetting" ("id", "groupName", "bankAccount", "monthlyFee", "rulesMarkdown") ' +
      'VALUES (?, ?, ?, ?, ?)'
    ).bind('default', '모임포켓 체험 모임', '', 30000,
      '### 체험 모임 안내\n\n이 사이트의 모임원·회비·장부는 가상 데이터입니다.\n\n1. 월 회비는 30,000원입니다.\n2. 실제 개인정보나 금융 자료를 입력하지 마세요.'),
  ];

  for (const member of members) {
    statements.push(database.prepare(
      'INSERT OR IGNORE INTO "Member" ("id", "name", "role", "isActive", "joinedAt") VALUES (?, ?, ?, 1, ?)'
    ).bind(member.id, member.name, member.role, createdAt));
    statements.push(database.prepare(
      'INSERT OR IGNORE INTO "MemberContact" ("memberId", "realName", "region", "address", "phone", "bank", "account", "holder", "vehicle", "hipassRegistered") ' +
      "VALUES (?, ?, ?, ?, '', '', '', '', ?, ?)"
    ).bind(member.id, member.name, '', member.address, demoVehicles[member.id], member.id === 'demo-member-b' ? 1 : 0));
    if (member.role === 'MEMBER') {
      statements.push(database.prepare(
        'INSERT OR IGNORE INTO "MemberCredential" ("memberId", "pinHash") VALUES (?, ?)'
      ).bind(member.id, 'demo:public'));
    }
  }

  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Event" ("id", "title", "description", "location", "address", "startAt", "createdAt") ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('demo-event', '가상 모임 산책', '일정과 참석 투표를 체험하는 예시 일정입니다.',
    '서울숲', '서울특별시 성동구 뚝섬로 273', eventStart, createdAt));

  for (const [index, member] of members.entries()) {
    const paid = index < 2;
    statements.push(database.prepare(
      'INSERT OR IGNORE INTO "DuesRecord" ("id", "year", "month", "status", "amount", "memberId", "updatedAt") ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).bind('demo-dues-' + member.id, year, month, paid ? 'PAID' : 'UNPAID',
      paid ? 30000 : 0, member.id, createdAt));
    if (paid) {
      statements.push(database.prepare(
        'INSERT OR IGNORE INTO "Transaction" ("id", "date", "type", "category", "amount", ' +
        '"description", "sourceType", "uniqueHash", "memberId", "createdAt") ' +
        "VALUES (?, ?, 'INCOME', '회비', 30000, ?, 'DEMO', ?, ?, ?)"
      ).bind('demo-payment-' + member.id, createdAt, '가상 회비 납부 (' + member.name + ')',
        'DEMO-PAYMENT-' + member.id, member.id, createdAt));
    }
  }

  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Transaction" ("id", "date", "type", "category", "amount", "description", "sourceType", "createdAt") ' +
    "VALUES (?, ?, 'EXPENSE', '식비', 12000, ?, 'DEMO', ?)"
  ).bind('demo-expense', createdAt, '가상 모임 간식 구매', createdAt));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "EventRsvp" ("id", "status", "eventId", "memberId") VALUES (?, ?, ?, ?)'
  ).bind('demo-rsvp-admin', 'ATTEND', 'demo-event', 'demo-admin'));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "EventRsvp" ("id", "status", "eventId", "memberId") VALUES (?, ?, ?, ?)'
  ).bind('demo-rsvp-a', 'MAYBE', 'demo-event', 'demo-member-a'));

  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Poll" ("id", "title", "allowMultiple", "allowAddOption", "isClosed", "closesAt", "createdAt") ' +
    'VALUES (?, ?, 0, 1, 0, ?, ?)'
  ).bind('demo-poll', '다음 가상 모임 활동은?', pollCloses, createdAt));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "PollOption" ("id", "text", "pollId") VALUES (?, ?, ?)'
  ).bind('demo-option-walk', '공원 산책', 'demo-poll'));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "PollOption" ("id", "text", "pollId") VALUES (?, ?, ?)'
  ).bind('demo-option-game', '보드게임', 'demo-poll'));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "PollVote" ("id", "optionId", "memberId") VALUES (?, ?, ?)'
  ).bind('demo-vote-admin', 'demo-option-walk', 'demo-admin'));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "PollVote" ("id", "optionId", "memberId") VALUES (?, ?, ?)'
  ).bind('demo-vote-a', 'demo-option-game', 'demo-member-a'));

  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Album" ("id", "title", "eventId", "createdAt") VALUES (?, ?, ?, ?)'
  ).bind('demo-album', '체험 앨범', 'demo-event', createdAt));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Post" ("id", "title", "content", "isNotice", "likes", "authorId", "createdAt") ' +
    'VALUES (?, ?, ?, 1, 0, ?, ?)'
  ).bind('demo-notice', '모임포켓 체험 안내',
    '가상 모임 데이터로 회비·장부·일정·투표·앨범 기능을 살펴보세요. 실제 개인정보와 금융 자료를 입력하지 마세요.',
    'demo-admin', createdAt));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Post" ("id", "title", "content", "isNotice", "likes", "authorId", "createdAt") ' +
    'VALUES (?, ?, ?, 0, 1, ?, ?)'
  ).bind('demo-post', '가상 모임에서 하고 싶은 활동', '일정과 투표에서 활동을 선택해 보세요.',
    'demo-member-a', createdAt));
  statements.push(database.prepare(
    'INSERT OR IGNORE INTO "Comment" ("id", "content", "postId", "authorId", "createdAt") VALUES (?, ?, ?, ?, ?)'
  ).bind('demo-comment', '체험용 댓글입니다.', 'demo-post', 'demo-member-b', createdAt));

  await database.batch(statements);
}

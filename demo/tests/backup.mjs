// Only for the local Wrangler preview. Exercise an authenticated export and a
// restore of the same synthetic records without writing a backup file to disk.
import assert from 'node:assert/strict';
const port = process.argv[2];
assert.match(port, /^\d{1,5}$/);
const origin = 'http://127.0.0.1:' + port;
let cookie = '';

async function api(path, body, status = 200) {
  const headers = { cookie, origin };
  if (body && !(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(origin + '/api/' + path, {
    headers, method: body ? 'POST' : 'GET', body, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  assert.equal(res.status, status, path + ' HTTP ' + res.status);
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return res;
}
function restore(buffer, status) {
  const form = new FormData();
  form.append('file', new Blob([buffer]), 'unit.moim-demo');
  return api('backup', form, status);
}

await api('auth', { action: 'verify_group', pin: '1234' });
await api('profile', { action: 'login', memberId: 'demo-member-a', pin: '123456' });
await api('backup', undefined, 403);
await api('auth', { action: 'logout_member' });
await api('profile', { action: 'login', memberId: 'demo-admin', pin: '9999' });
const download = await api('backup');
const backup = new Uint8Array(await download.arrayBuffer());
assert.ok(download.headers.get('content-disposition')?.includes('.moim-demo'));
assert.ok(backup.length > 1000);
assert.ok(!new TextDecoder().decode(backup).includes('demo-admin'));
const tampered = backup.slice();
tampered[tampered.length - 1] ^= 1;
await restore(tampered, 400);
await restore(new TextEncoder().encode('SQLite format 3'), 400);
const before = await (await api('settlement')).json();
const year = new Date().getFullYear();
const ledger = async () => (await (await api('ledger?year=' + year)).json()).transactions.length;
const previous = await ledger();
try {
  const invalid = { mode:'imap', imapHost:'example.invalid', imapPort:993, imapUser:'invalid', imapPass:'unused' };
  await api('import/kakao', invalid, 400);
  const csv = '거래일시,구분,거래금액,거래 후 잔액,거래구분,내용,메모\n' +
    year + '-01-01 11:42:09,출금,-7351,132649,일반이체,테스트식당,백업검증';
  const imported = await (await api('import/kakao', {
    mode:'webhook', filename:'test.csv', autoRegisterMembers:false,
    base64File:Buffer.from(csv).toString('base64'),
  })).json();
  assert.equal(imported.insertedCount, 1);
  assert.equal(await ledger(), previous + 1);
} finally {
  await restore(backup, 200);
}
assert.equal((await (await api('auth')).json()).isGroupVerified, false);
await api('auth', { action:'verify_group',pin:'1234' });
await api('profile', { action:'login',memberId:'demo-admin',pin:'9999' });
assert.equal(await ledger(), previous);
const after = await (await api('settlement')).json();
assert.deepEqual(after, before);
await api('auth', { action:'logout_all' });
console.log('PASS · 일반 회원 차단, 암호화 백업, 파일 변조·운영 DB 거부, 메일 입력 검증, 가상 거래 가져오기, 복원, 세션 종료');

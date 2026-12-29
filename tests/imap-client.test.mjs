import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import tls from 'node:tls';
import { fetchLatestKakaoExcelFromImap } from '../src/lib/imap-client.ts';

const config = { host: 'mail.example.test', port: 993, user: 'test@example.test', pass: 'test-only' };

function testMailbox(t) {
  const socket = new EventEmitter();
  const sent = [];
  socket.write = command => sent.push(command);
  socket.end = t.mock.fn();
  socket.destroy = t.mock.fn();
  const connect = t.mock.method(tls, 'connect', () => socket);
  const reply = chunk => socket.emit('data', Buffer.from(chunk, 'latin1'));
  return { socket, sent, reply, connect };
}

test('메일은 TLS로 연결하고 최신 15통을 읽음 처리 없이 가져온다', async t => {
  const { socket, sent, reply, connect } = testMailbox(t);
  const account = { ...config, pass: 'test"\\value', maxBytes: 1024 * 1024 };
  const attachment = fetchLatestKakaoExcelFromImap(account);
  assert.deepEqual(connect.mock.calls[0].arguments[0], {
    host: config.host, port: 993, servername: config.host, rejectUnauthorized: true,
  });
  reply('* OK ready\r\n');
  assert.equal(sent[0], 'A1 LOGIN "test@example.test" "test\\"\\\\value"\r\n');
  reply('A1 OK logged in\r\n');
  assert.equal(sent[1], 'A2 SELECT INBOX\r\n');
  reply('* 19 EXISTS\r\nA2 OK\r\n');
  assert.equal(sent[2], 'A3 FETCH 5:19 (BODY.PEEK[])\r\n');
  const bytes = Buffer.alloc(250, 19);
  reply('* 19 FETCH\r\n--test\r\nContent-Disposition: attachment; filename="demo.xlsx"\r\n');
  reply('Content-Transfer-Encoding: base64\r\n\r\n' + bytes.toString('base64') + '\r\n--test--\r\nA3 OK\r\n');
  const parsed = await attachment;
  assert.equal(parsed.filename, 'demo.xlsx');
  assert.deepEqual(parsed.buffer, bytes);
  assert.equal(sent[3], 'A4 LOGOUT\r\n');
  assert.equal(socket.end.mock.callCount(), 1);
});

test('인증 정보에 제어 문자가 있으면 연결 전에 중지한다', async t => {
  const { connect } = testMailbox(t);
  for (const input of [{ user: 'user\r\n' }, { pass: 'a\0b' }]) {
    await assert.rejects(fetchLatestKakaoExcelFromImap({ ...config, ...input }), /로그인 정보/);
  }
  assert.equal(connect.mock.callCount(), 0);
});

test('데모의 메일 응답 용량 제한을 청크에 걸쳐 적용한다', async t => {
  const { socket, reply } = testMailbox(t);
  const attachment = fetchLatestKakaoExcelFromImap({ ...config, maxBytes: 50 });
  reply('* OK ready\r\n');
  reply('A1 OK\r\n');
  reply('* 1 EXISTS\r\nA2 OK\r\n');
  reply('a'.repeat(30));
  reply('b'.repeat(21));
  await assert.rejects(attachment, /크기/);
  assert.equal(socket.destroy.mock.callCount(), 1);
});

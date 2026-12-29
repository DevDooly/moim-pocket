import { env } from 'cloudflare:workers';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { getDatabase } from '@/lib/prisma';
import { allowAttempt, forbidden, isAdmin, privateJson, tooMany } from '@/lib/admin';

export const dynamic = 'force-dynamic';

// Demo-only backups never contain live data, sessions, worker bindings or mail logins.
// Parent tables first. Only restore a complete archive authenticated by this Worker.
const tables = [
  'GroupSetting', 'Member', 'MemberContact', 'MemberCredential', 'TreasurerLink',
  'Event', 'EventRsvp', 'TripSettlement', 'Poll', 'PollOption', 'PollVote', 'PollSchedule',
  'Transaction', 'DuesRecord', 'Album', 'Photo', 'Post', 'Comment',
] as const;
const heading = Buffer.from('moim-demo-v1\n');
const maxSize = 1_500_000;
const fields = (table: string) => table === 'GroupSetting'
  ? '"id","groupName","bankAccount","monthlyFee","rulesMarkdown"' : '*';

function backupKey() {
  if (!env.SESSION_SECRET) throw new Error('Missing demo secret');
  return createHmac('sha256', env.SESSION_SECRET).update(heading).digest();
}

export async function GET(req: Request) {
  if (!isAdmin(req)) return forbidden();
  if (!allowAttempt('demo-backup', 5, 60_000)) return tooMany();
  try {
    const db = getDatabase();
    const list = await db.batch(tables.map(t => db.prepare(`SELECT ${fields(t)} FROM "${t}"`)));
    const records = Object.fromEntries(tables.map((table, i) => [table, list[i].results]));
    const iv = randomBytes(12);
    const encrypt = createCipheriv('aes-256-gcm', backupKey(), iv);
    const ciphertext = Buffer.concat([encrypt.update(JSON.stringify(records), 'utf8'), encrypt.final()]);
    const backup = Buffer.concat([heading, iv, encrypt.getAuthTag(), ciphertext]);
    if (backup.length > maxSize) return privateJson({ error: '데모 백업 용량을 초과했습니다.' }, 413);
    return new Response(new Uint8Array(backup), { headers: {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="moim-${new Date().toISOString().slice(0, 10)}.moim-demo"`,
    } });
  } catch {
    return privateJson({ error: '가상 모임 백업에 실패했습니다.' }, 500);
  }
}

export async function POST(req: Request) {
  if (!isAdmin(req)) return forbidden();
  if (!allowAttempt('demo-restore', 3, 60_000)) return tooMany();
  const invalid = () => privateJson({ error: '이 데모의 유효한 .moim-demo 파일을 선택하세요.' }, 400);
  if (Number(req.headers.get('content-length')) > maxSize + 4096) return invalid();
  const db = getDatabase();
  const statements = [db.prepare('DELETE FROM "DemoSession"')];
  try {
    const file = (await req.formData()).get('file');
    if (!(file instanceof File) || file.size > maxSize || !file.name.endsWith('.moim-demo')) return invalid();
    const data = Buffer.from(await file.arrayBuffer());
    if (!data.subarray(0, heading.length).equals(heading)) return invalid();
    const body = data.subarray(heading.length);
    const decrypt = createDecipheriv('aes-256-gcm', backupKey(), body.subarray(0, 12));
    decrypt.setAuthTag(body.subarray(12, 28));
    const rows = JSON.parse(Buffer.concat([decrypt.update(body.subarray(28)), decrypt.final()]).toString('utf8'));
    if (!rows.Member?.some((m: { id: string }) => m.id === 'demo-admin')) return invalid();
    for (const table of [...tables].reverse()) statements.push(db.prepare(`DELETE FROM "${table}"`));
    for (const table of tables) {
      if (!Array.isArray(rows[table])) return invalid();
      if (!rows[table].length) continue;
      const names = Object.keys(rows[table][0]);
      if (!names.length || names.some(n => !/^[A-Za-z][A-Za-z0-9_]*$/.test(n))) return invalid();
      const keys = names.map(n => `"${n}"`).join(',');
      const values = names.map(n => `json_extract(value, '$.${n}')`).join(',');
      statements.push(db.prepare(
        `INSERT INTO "${table}" (${keys}) SELECT ${values} FROM json_each(?)`
      ).bind(JSON.stringify(rows[table])));
    }
  } catch {
    return invalid();
  }
  try {
    // D1 executes this entire batch atomically, including session invalidation.
    await db.batch(statements);
    return privateJson({ ok: true });
  } catch {
    return privateJson({ error: '복원에 실패하여 기존 데이터를 유지했습니다.' }, 409);
  }
}

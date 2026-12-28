import { randomBytes, randomInt } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();
const url = process.env.DATABASE_URL;
if (!url?.startsWith('file:')) throw new Error('SQLite DATABASE_URL is required');
const filename = url.slice(5).split('?')[0];
if (!filename) throw new Error('Missing SQLite filename');
const db = path.resolve('prisma', filename);
mkdirSync(path.dirname(db), { recursive: true });
closeSync(openSync(db, 'a', 0o600));

dotenv.config({ path: '.env.local' });
if (!process.env.PROFILE_PEPPER) {
  appendFileSync('.env.local', '\nPROFILE_PEPPER=' + randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
}
if (!process.env.ADMIN_PIN) {
  appendFileSync('.env.local', '\nADMIN_PIN=' + randomInt(10000000, 100000000) + '\n', { mode: 0o600 });
  console.log('새 총무 코드를 .env.local에 저장했습니다.');
}
if (!process.env.GROUP_PIN) {
  appendFileSync('.env.local', '\nGROUP_PIN=' + randomInt(10000000, 100000000) + '\n', { mode: 0o600 });
  console.log('새 모임 입장 코드를 .env.local에 저장했습니다.');
}

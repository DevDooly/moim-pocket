import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTourKey, saveTourKey } from '../src/lib/tour-key.ts';

test('총무가 등록한 키를 암호화하고 환경 변수를 우선하며 손상된 파일은 사용하지 않는다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'moim-tour-secret-'));
  const env = { ...process.env };
  t.after(async () => {
    process.env = env;
    await rm(dir, { recursive: true, force: true });
  });
  delete process.env.TOUR_API_KEY;
  process.env.PROFILE_PEPPER = randomBytes(32).toString('hex');
  assert.equal(await readTourKey(dir), '');
  await saveTourKey(dir, 'fixture-service-key1');
  const [name] = await readdir(dir);
  const file = join(dir, name);
  const data = await readFile(file);
  assert(!data.includes('fixture-service-key1'));
  assert.equal(await readTourKey(dir), 'fixture-service-key1');
  await saveTourKey(dir, 'fixture-service-key2');
  process.env.TOUR_API_KEY = ' environment ';
  assert.equal(await readTourKey(dir), 'environment');
  delete process.env.TOUR_API_KEY;
  assert.equal(await readTourKey(dir), 'fixture-service-key2');
  data[28] ^= 1;
  await writeFile(file, data);
  assert.equal(await readTourKey(dir), '');
});

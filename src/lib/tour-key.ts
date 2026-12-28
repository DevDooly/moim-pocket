import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const filename = 'service-key.v1';
const algorithm = 'aes-256-gcm';

function storageKey() {
  const secret = process.env.PROFILE_PEPPER;
  if (!secret || secret.length < 32) throw new Error('Missing server secret');
  return Buffer.from(hkdfSync('sha256', secret, '', 'moim-pocket/tour-api-key/v1', 32));
}

// A portal key may also grant access to unrelated public datasets. Keep it out
// of DB exports, the public catalog, client responses, and the gallery.
export async function saveTourKey(dir: string, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, storageKey(), iv);
  const body = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  const file = join(dir, filename);
  const temp = file + '.' + randomUUID();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, Buffer.concat([iv, cipher.getAuthTag(), body]), { mode: 0o600, flag: 'wx' });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export async function readTourKey(dir: string): Promise<string> {
  if (process.env.TOUR_API_KEY?.trim()) return process.env.TOUR_API_KEY.trim();
  try {
    const data = await readFile(join(dir, filename));
    const decipher = createDecipheriv(algorithm, storageKey(), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    // No key yet, or the server secret has changed and re-entry is required.
    return '';
  }
}

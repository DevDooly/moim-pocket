import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// The DB backup contains only a salted hash. The server-side pepper is separate.
async function derive(pin: string, salt: Buffer) {
  const pepper = process.env.PROFILE_PEPPER;
  if (!pepper || pepper.length < 32) throw new Error('PROFILE_PEPPER missing');
  const input = createHmac('sha256', pepper).update(pin).digest();
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(input, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPin(pin: string) {
  const salt = randomBytes(16);
  const digest = await derive(pin, salt);
  return ['v1', salt.toString('hex'), digest.toString('hex')].join(':');
}

export async function verifyPin(pin: string, hash: string | null) {
  if (!hash || !/^v1:[a-f0-9]{32}:[a-f0-9]{64}$/.test(hash)) return false;
  const [, salt, expected] = hash.split(':');
  return timingSafeEqual(await derive(pin, Buffer.from(salt, 'hex')), Buffer.from(expected, 'hex'));
}
